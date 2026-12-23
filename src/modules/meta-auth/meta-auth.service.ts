import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { ExchangeCodeDto } from './dto/exchange-code.dto';
import { PrismaService } from '../../config/prisma.service';
import { Aes256GcmService } from '../../common/encryption/aes-256-gcm.service';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class MetaAuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly prismaService: PrismaService,
    private readonly aesService: Aes256GcmService,
  ) {}

  private readonly logger = new Logger(MetaAuthService.name);

  async exchangeCode(dto: ExchangeCodeDto, userId: string) {
    const appId = this.configService.get<string>('meta.appId');
    const appSecret = this.configService.get<string>('meta.appSecret');
    const graphApiVersion =
      this.configService.get<string>('meta.graphApiVersion') || 'v21.0';
    const encryptionKey = this.configService.get<string>('encryption.key');

    if (!appId || !appSecret || !encryptionKey) {
      throw new HttpException(
        'Configurações da Meta ou chaves de criptografia não foram carregadas corretamente.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    if (!userId) {
      throw new HttpException(
        'Usuário não autenticado.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    try {
      console.log(
        '[exchangeCode] code inicio:',
        dto.code?.substring(0, 8),
        '| userId:',
        userId,
        '| waba_id dto:',
        dto.waba_id,
        '| phone_number_id dto:',
        dto.phone_number_id,
        '| business_id dto:',
        dto.business_id,
      );

      // PASSO 1: code -> short-lived user token
      const shortTokenRes = await firstValueFrom(
        this.httpService.get(
          `https://graph.facebook.com/${graphApiVersion}/oauth/access_token`,
          {
            params: {
              client_id: appId,
              client_secret: appSecret,
              code: dto.code,
            },
          },
        ),
      );

      const shortLivedToken = shortTokenRes.data?.access_token;
      if (!shortLivedToken) {
        throw new HttpException(
          'Token de acesso não retornado pelo Meta',
          HttpStatus.BAD_GATEWAY,
        );
      }

      // PASSO 2: short-lived -> long-lived
      const longTokenRes = await firstValueFrom(
        this.httpService.get(
          `https://graph.facebook.com/${graphApiVersion}/oauth/access_token`,
          {
            params: {
              grant_type: 'fb_exchange_token',
              client_id: appId,
              client_secret: appSecret,
              fb_exchange_token: shortLivedToken,
            },
          },
        ),
      );

      const accessToken = longTokenRes.data?.access_token;
      const expiresIn = longTokenRes.data?.expires_in;
      const tokenExpiresAt = expiresIn
        ? new Date(Date.now() + expiresIn * 1000)
        : null;

      // Debug Token
      const debugRes = await firstValueFrom(
        this.httpService.get(
          `https://graph.facebook.com/${graphApiVersion}/debug_token`,
          {
            params: {
              input_token: accessToken,
              access_token: `${appId}|${appSecret}`,
            },
          },
        ),
      );

      console.log(
        '[exchangeCode] scopes:',
        JSON.stringify(debugRes.data?.data?.scopes),
      );
      console.log('[exchangeCode] user_id:', debugRes.data?.data?.user_id);

      // ============================================================
      // PASSO 3: descobrir o WABA
      // ============================================================
      let wabaId = dto.waba_id;
      let phoneNumberId = dto.phone_number_id;
      const businessIdFromDto = dto.business_id;

      if (!wabaId && businessIdFromDto) {
        console.log(
          '[exchangeCode] Tentativa 2 - buscando WABA via business_id:',
          businessIdFromDto,
        );
        const ownedRes = await firstValueFrom(
          this.httpService.get(
            `https://graph.facebook.com/${graphApiVersion}/${businessIdFromDto}/owned_whatsapp_business_accounts`,
            {
              params: { access_token: accessToken },
            },
          ),
        );
        const wabas = ownedRes.data?.data || [];
        if (wabas.length > 0) wabaId = wabas[0].id;
      }

      // Tentativa 3: último recurso - lista businesses
      if (!wabaId) {
        console.log('[exchangeCode] Tentativa 3 - listando /me/businesses');
        const businessesRes = await firstValueFrom(
          this.httpService.get(
            `https://graph.facebook.com/${graphApiVersion}/me/businesses`,
            {
              params: {
                fields: 'id,name,owned_whatsapp_business_accounts{id,name}',
                access_token: accessToken,
              },
            },
          ),
        );
        const businesses = businessesRes.data?.data || [];
        for (const business of businesses) {
          const wabas = business.owned_whatsapp_business_accounts?.data || [];
          if (wabas.length > 0) {
            wabaId = wabas[0].id;
            break;
          }
        }
      }

      if (!wabaId) {
        throw new HttpException(
          'Signup concluído, mas WABA não encontrada no ecossistema da Meta.',
          HttpStatus.BAD_GATEWAY,
        );
      }

      // ============================================================
      // PASSO 4: buscar os números
      // ============================================================
      let phoneNumbers: any[] = [];

      if (phoneNumberId) {
        phoneNumbers = [{ id: phoneNumberId }];
      } else {
        const wabaRes = await firstValueFrom(
          this.httpService.get(
            `https://graph.facebook.com/${graphApiVersion}/${wabaId}`,
            {
              params: {
                fields:
                  'id,name,phone_numbers{id,display_phone_number,verified_name,quality_rating,code_verification_status}',
                access_token: accessToken,
              },
            },
          ),
        );
        phoneNumbers = wabaRes.data?.phone_numbers?.data || [];
        phoneNumberId = phoneNumbers[0]?.id || null;
      }

      if (!phoneNumberId) {
        throw new HttpException(
          'WABA encontrada, mas nenhum número de telefone associado.',
          HttpStatus.BAD_GATEWAY,
        );
      }

      // Criptografia dos tokens
      const encrypted = this.aesService.encrypt(accessToken, encryptionKey);
      const displayPhoneNumber = phoneNumbers[0]?.display_phone_number || null;

      // Salvando no banco de dados com tratamento completo
      const savedAccount = await this.prismaService.whatsappAccount.upsert({
        where: { wabaId },
        update: {
          userAccessToken: encrypted.ciphertext,
          tokenIv: encrypted.iv,
          tokenAuthTag: encrypted.authTag,
          phoneNumberId,
          phoneNumber: displayPhoneNumber,
          businessId: businessIdFromDto || undefined,
          tokenExpiresAt,
          status: 'CONNECTED',
        },
        create: {
          wabaId,
          phoneNumberId,
          phoneNumber: displayPhoneNumber,
          businessId: businessIdFromDto ?? null,
          userAccessToken: encrypted.ciphertext,
          tokenIv: encrypted.iv,
          tokenAuthTag: encrypted.authTag,
          tokenExpiresAt,
          status: 'CONNECTED',
          userId: userId,
        },
      });

      // PASSO 5: assinar app na WABA para habilitar recebimento de mensagens via webhook
      // Idempotente: WABA já assinada retorna success=true sem erro de duplicidade.
      try {
        await this.subscribeAppToWaba(wabaId, accessToken);
      } catch (subscribeError: any) {
        const metaResponse = subscribeError?.response?.data;
        this.logger.error(
          `[exchangeCode] Falha ao assinar app na WABA ${wabaId}: ${JSON.stringify(
            metaResponse ?? subscribeError?.message,
          )}`,
        );
        throw new HttpException(
          'Conta conectada, mas falha ao ativar recebimento de mensagens. Tente conectar novamente.',
          HttpStatus.BAD_GATEWAY,
        );
      }

      return savedAccount;
    } catch (error: any) {
      if (error instanceof HttpException) throw error;
      const metaError = error?.response?.data?.error;
      console.error(
        '[exchangeCode] Meta error:',
        JSON.stringify(metaError ?? error?.message),
      );
      throw new HttpException(
        error?.response?.data?.error?.message ||
          'Falha ao autenticar com a API da 【entity-Meta¦canonical_name=Meta】.',
        error?.status || HttpStatus.BAD_GATEWAY,
      );
    }
  }

  async subscribeAppToWaba(wabaId: string, accessToken: string): Promise<void> {
    const graphApiVersion =
      this.configService.get<string>('meta.graphApiVersion') || 'v21.0';
    const url = `https://graph.facebook.com/${graphApiVersion}/${wabaId}/subscribed_apps`;

    const response = await firstValueFrom(
      this.httpService.post(
        url,
        {},
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      ),
    );

    const data = response.data as { success?: boolean };

    if (data?.success !== true) {
      throw new Error(
        `Falha ao assinar app na WABA ${wabaId}: HTTP ${response.status} ${JSON.stringify(data)}`,
      );
    }

    this.logger.log(`App assinado na WABA ${wabaId} (subscribed_apps ok)`);
  }
}
