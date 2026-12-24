import {
  Injectable,
  Logger,
  HttpException,
  HttpStatus,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { PrismaService } from '../../config/prisma.service';
import { Aes256GcmService } from '../../common/encryption/aes-256-gcm.service';
import { MetaAuthService } from '../meta-auth/meta-auth.service';
import { SendMessageDto } from './dto/send-message.dto';

@Injectable()
export class WhatsappService {
  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
    private readonly prismaService: PrismaService,
    private readonly aesService: Aes256GcmService,
    private readonly metaAuthService: MetaAuthService,
  ) {}

  private readonly logger = new Logger(WhatsappService.name);

  async registerPhoneNumber(userId: string, wabaId: string, pin: string) {
    if (!userId) {
      throw new UnauthorizedException('Usuário não identificado no token.');
    }

    const graphApiVersion =
      this.configService.get<string>('meta.graphApiVersion') || 'v21.0';
    const encryptionKey = this.configService.get<string>('encryption.key');

    const account = await this.prismaService.whatsappAccount.findFirst({
      where: { userId, wabaId },
    });

    if (!account?.phoneNumberId) {
      throw new BadRequestException(
        'phone_number_id não encontrado para essa WABA. Refaça o Embedded Signup.',
      );
    }

    if (!account.userAccessToken || !account.tokenIv || !account.tokenAuthTag) {
      throw new BadRequestException('Token da WABA não encontrado.');
    }

    const accessToken = this.aesService.decrypt(
      account.userAccessToken,
      encryptionKey,
      account.tokenIv,
      account.tokenAuthTag,
    );

    let data: any;
    try {
      const response = await this.httpService
        .post(
          `https://graph.facebook.com/${graphApiVersion}/${account.phoneNumberId}/register`,
          {
            messaging_product: 'whatsapp',
            pin,
          },
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        )
        .toPromise();
      data = response.data;
    } catch (error) {
      const message =
        error?.response?.data?.error?.message ||
        'Falha ao registrar número na Meta';
      const status = error?.response?.status || HttpStatus.BAD_GATEWAY;
      throw new HttpException(message, status);
    }

    await this.prismaService.whatsappAccount.update({
      where: { id: account.id },
      data: { status: 'REGISTERED' },
    });

    // Assinar app na WABA para habilitar recebimento de mensagens via webhook
    try {
      await this.metaAuthService.subscribeAppToWaba(wabaId, accessToken);
    } catch (error: any) {
      const metaResponse = error?.response?.data;
      this.logger.error(
        `[registerPhoneNumber] Falha ao assinar app na WABA ${wabaId}: ${JSON.stringify(
          metaResponse ?? error?.message,
        )}`,
      );
    }

    return {
      success: true,
      data,
    };
  }

  async sendMessage(
    phoneNumberId: string,
    dto: SendMessageDto,
    userId: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('Usuário não identificado no token.');
    }

    const graphApiVersion =
      this.configService.get<string>('meta.graphApiVersion') || 'v21.0';
    const encryptionKey = this.configService.get<string>('encryption.key');

    const account = await this.prismaService.whatsappAccount.findFirst({
      where: {
        phoneNumberId: phoneNumberId,
        userId,
      },
    });

    if (!account) {
      throw new BadRequestException(
        'Phone number ID não encontrado nas contas vinculadas',
      );
    }

    const accessToken = this.aesService.decrypt(
      account.userAccessToken,
      encryptionKey,
      account.tokenIv,
      account.tokenAuthTag,
    );

    const isOutside24h = dto._24h_window === false;
    if (dto.type !== 'template' && isOutside24h) {
      throw new BadRequestException(
        'Mensagens fora da janela de 24h devem usar templates. Use o tipo template ou garanta que está dentro da janela.',
      );
    }

    const payload: any = { ...dto };
    delete payload._24h_window;

    try {
      const response = await this.httpService
        .post(
          `https://graph.facebook.com/${graphApiVersion}/${phoneNumberId}/messages`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        )
        .toPromise();

      const sent = response.data as {
        messages?: Array<{ id: string }>;
        contacts?: Array<{ wa_id: string }>;
      };
      const wamid = sent.messages?.[0]?.id;
      const waId = sent.contacts?.[0]?.wa_id ?? dto.to;
      const body =
        dto.type === 'template'
          ? `[template: ${dto.template?.name ?? 'unknown'}]`
          : dto.type === 'text'
            ? typeof dto.text?.body === 'string'
              ? dto.text.body
              : ''
            : `[${dto.type}]`;

      try {
        if (!account.wabaId) {
          console.warn('[whatsapp] wabaId ausente; gravação de saída ignorada');
        } else {
          const conversation = await this.prismaService.conversation.upsert({
            where: {
              phoneNumberId_waId: {
                phoneNumberId,
                waId,
              },
            },
            create: {
              userId,
              wabaId: account.wabaId,
              phoneNumberId,
              waId,
            },
            update: {},
          });

          if (wamid) {
            await this.prismaService.message.upsert({
              where: { wabaMessageId: wamid },
              create: {
                conversationId: conversation.id,
                wabaMessageId: wamid,
                direction: 'OUTBOUND',
                type: dto.type,
                body,
                status: 'accepted',
                rawPayload: sent,
              },
              update: {},
            });
          }

          await this.prismaService.conversation.update({
            where: { id: conversation.id },
            data: { lastMessageAt: new Date() },
          });
        }
      } catch (error) {
        console.error('[whatsapp] falha ao gravar mensagem de saída', error);
      }

      return {
        success: true,
        data: response.data,
      };
    } catch (error) {
      const message =
        error?.response?.data?.error?.message ||
        'Erro ao enviar mensagem para Meta';
      const status = error?.response?.status || HttpStatus.BAD_GATEWAY;
      throw new HttpException(message, status);
    }
  }
}
