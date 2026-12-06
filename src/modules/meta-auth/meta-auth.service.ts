import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { ExchangeCodeDto } from './dto/exchange-code.dto';
import { PrismaService } from '../../config/prisma.service';
import { Aes256GcmService } from '../../common/encryption/aes-256-gcm.service';
// import * as crypto from 'crypto';

@Injectable()
export class MetaAuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly prismaService: PrismaService,
    private readonly aesService: Aes256GcmService,
  ) {}

  async exchangeCode(dto: ExchangeCodeDto) {
    const appId = this.configService.get<string>('meta.appId');
    const appSecret = this.configService.get<string>('meta.appSecret');
    const graphApiVersion =
      this.configService.get<string>('meta.graphApiVersion') || 'v21.0';

    if (!appId || !appSecret) {
      throw new HttpException(
        'APP_ID e APP_SECRET são obrigatórios',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    try {
      console.log(
        '[exchangeCode] code inicio:',
        dto.code?.substring(0, 8),
        '| waba_id dto:',
        dto.waba_id,
        '| phone_number_id dto:',
        dto.phone_number_id,
        '| business_id dto:',
        dto.business_id,
      );

      // PASSO 1: code -> short-lived user token
      const shortTokenRes = await this.httpService
        .get(
          `https://graph.facebook.com/${graphApiVersion}/oauth/access_token`,
          {
            params: {
              client_id: appId,
              client_secret: appSecret,
              code: dto.code,
            },
          },
        )
        .toPromise();

      const shortLivedToken = shortTokenRes.data.access_token;
      if (!shortLivedToken) {
        throw new HttpException(
          'Token de acesso não retornado pelo Meta',
          HttpStatus.BAD_GATEWAY,
        );
      }

      // PASSO 2: short-lived -> long-lived
      const longTokenRes = await this.httpService
        .get(
          `https://graph.facebook.com/${graphApiVersion}/oauth/access_token`,
          {
            params: {
              grant_type: 'fb_exchange_token',
              client_id: appId,
              client_secret: appSecret,
              fb_exchange_token: shortLivedToken,
            },
          },
        )
        .toPromise();

      const accessToken = longTokenRes.data.access_token;
      const expiresIn = longTokenRes.data.expires_in; // em segundos, ~60 dias
      const tokenExpiresAt = expiresIn
        ? new Date(Date.now() + expiresIn * 1000)
        : null;

      const debugRes = await this.httpService
        .get(`https://graph.facebook.com/${graphApiVersion}/debug_token`, {
          params: {
            input_token: accessToken,
            access_token: `${appId}|${appSecret}`,
          },
        })
        .toPromise();
      console.log(
        '[exchangeCode] scopes:',
        JSON.stringify(debugRes.data?.data?.scopes),
      );
      console.log('[exchangeCode] user_id:', debugRes.data?.data?.user_id);

      // ============================================================
      // PASSO 3: descobrir o WABA - CORRIGIDO
      // Ordem: 1) dto.waba_id -> 2) dto.business_id -> 3) /me/businesses
      // Se já veio waba_id + phone_number_id, NÃO busca nada. Usa direto.
      // ============================================================
      let wabaId = dto.waba_id;
      let phoneNumberId = dto.phone_number_id;
      const businessIdFromDto = dto.business_id;

      // Tentativa 2: veio business_id, usa ele direto
      if (!wabaId && businessIdFromDto) {
        console.log(
          '[exchangeCode] Tentativa 2 - buscando WABA via business_id:',
          businessIdFromDto,
        );
        const ownedRes = await this.httpService
          .get(
            `https://graph.facebook.com/${graphApiVersion}/${businessIdFromDto}/owned_whatsapp_business_accounts`,
            {
              params: { access_token: accessToken },
            },
          )
          .toPromise();
        const wabas = ownedRes.data?.data || [];
        console.log('[exchangeCode] WABAs do business:', JSON.stringify(wabas));
        if (wabas.length > 0) {
          wabaId = wabas[0].id;
        }
      }

      // Tentativa 3: último recurso - lista businesses
      if (!wabaId) {
        console.log('[exchangeCode] Tentativa 3 - listando /me/businesses');
        const businessesRes = await this.httpService
          .get(`https://graph.facebook.com/${graphApiVersion}/me/businesses`, {
            params: {
              fields: 'id,name,owned_whatsapp_business_accounts{id,name}',
              access_token: accessToken,
            },
          })
          .toPromise();
        const businesses = businessesRes.data?.data || [];
        console.log(
          '[exchangeCode] businesses com WABA:',
          JSON.stringify(businesses),
        );
        for (const business of businesses) {
          const wabas = business.owned_whatsapp_business_accounts?.data || [];
          if (wabas.length > 0) {
            wabaId = wabas[0].id;
            console.log('[exchangeCode] WABA achado via businesses:', wabaId);
            break;
          }
        }
      }

      if (!wabaId) {
        console.log(
          'NAO TEM WABA ID. business_id recebido:',
          businessIdFromDto,
        );
        throw new HttpException(
          'Signup concluído, mas WABA não encontrada. O frontend não enviou waba_id e a API não retornou nenhuma conta.',
          HttpStatus.BAD_GATEWAY,
        );
      }

      console.log('[exchangeCode] WABA final:', wabaId);

      // ============================================================
      // PASSO 4: buscar os números - SÓ SE NÃO VEIO DO FRONTEND
      // ============================================================
      let phoneNumbers: any[] = [];

      if (phoneNumberId) {
        // Já temos o ID do popup, não precisa buscar. Monta o mínimo pra salvar.
        console.log(
          '[exchangeCode] Usando phone_number_id do frontend:',
          phoneNumberId,
        );
        phoneNumbers = [{ id: phoneNumberId }];
      } else {
        console.log('PASSO 4 - buscando phone_numbers da API');
        const wabaRes = await this.httpService
          .get(`https://graph.facebook.com/${graphApiVersion}/${wabaId}`, {
            params: {
              fields:
                'id,name,phone_numbers{id,display_phone_number,verified_name,quality_rating,code_verification_status}',
              access_token: accessToken,
            },
          })
          .toPromise();

        phoneNumbers = wabaRes.data.phone_numbers?.data || [];
        phoneNumberId = phoneNumbers[0]?.id || null;
        console.log(
          '[exchangeCode] phoneNumbers encontrados:',
          phoneNumbers.length,
        );
      }

      if (!phoneNumberId) {
        throw new HttpException(
          'WABA encontrada, mas nenhum número de telefone associado a ela.',
          HttpStatus.BAD_GATEWAY,
        );
      }

      const encrypted = this.aesService.encrypt(
        accessToken,
        this.configService.get<string>('encryption.key'),
      );

      const displayPhoneNumber = phoneNumbers[0]?.display_phone_number || null;

      await this.prismaService.whatsappAccount.upsert({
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
          userId: dto.userId, // <-- OBRIGATÓRIO no seu model
          wabaId,
          phoneNumberId,
          phoneNumber: displayPhoneNumber,
          businessId: businessIdFromDto,
          userAccessToken: encrypted.ciphertext,
          tokenIv: encrypted.iv,
          tokenAuthTag: encrypted.authTag,
          tokenExpiresAt,
          status: 'CONNECTED',
        },
      });

      return {
        success: true,
        waba_id: wabaId,
        phone_number_id: phoneNumberId,
        phone_numbers: phoneNumbers,
        expires_in: expiresIn,
        token_expires_at: tokenExpiresAt,
      };
    } catch (error) {
      if (error instanceof HttpException) {
        console.log('[exchangeCode] Nosso erro:', error.message);
        throw error;
      }
      const message =
        error?.response?.data?.error?.message || 'Erro ao comunicar com Meta';
      console.log(
        '[exchangeCode] Meta error:',
        JSON.stringify(error?.response?.data, null, 2),
      );
      throw new HttpException(message, HttpStatus.BAD_GATEWAY);
    }
  }
}
