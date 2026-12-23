import {
  Injectable,
  Logger,
  HttpStatus,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import * as crypto from 'crypto';
import { PrismaService } from '../../config/prisma.service';

@Injectable()
export class WebhooksService {
  constructor(
    private readonly configService: ConfigService,
    private readonly prismaService: PrismaService,
  ) {}

  private readonly logger = new Logger(WebhooksService.name);

  // GET /v1/webhooks/whatsapp
  verify(mode: string, verifyToken: string, challenge: string, res: Response) {
    // NÃO é o appSecret. É o token que você cadastra no painel da Meta.
    // .env: META_VERIFY_TOKEN=meu_token_secreto_123
    const expected = this.configService.get<string>('meta.verifyToken');

    if (mode === 'subscribe' && verifyToken === expected) {
      return res.status(HttpStatus.OK).send(challenge);
    }
    throw new ForbiddenException('Verify token inválido');
  }

  // POST /v1/webhooks/whatsapp
  async handle(req: Request, res: Response) {
    this.validateSignature(req);

    const body = req.body as any;

    // Responde rápido pra 【entity-Meta¦canonical_name=Meta】 não reenviar. Processa depois.
    res.status(HttpStatus.OK).send('EVENT_RECEIVED');

    // Processa sem travar a resposta
    this.processPayload(body).catch((err) => console.error('[webhook]', err));
  }

  private validateSignature(req: Request) {
    const appSecret = this.configService.get<string>('meta.appSecret');
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const rawBody = (req as any).rawBody as Buffer | undefined;

    if (!signature?.startsWith('sha256=') || !rawBody) {
      throw new UnauthorizedException('Assinatura ausente');
    }

    const expected =
      'sha256=' +
      crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');

    if (
      signature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ) {
      throw new UnauthorizedException('Assinatura inválida');
    }
  }

  private async processPayload(body: any) {
    const entries = body?.entry ?? [];

    for (const entry of entries) {
      const wabaId = entry?.id;
      const changes = entry?.changes ?? [];

      for (const change of changes) {
        const field = change?.field; // messages, message_template_status_update, etc
        const value = change?.value;

        if (!value) continue;

        // Salva evento bruto pra debug
        await this.prismaService.webhookEvent.create({
          data: { wabaId, eventType: field, rawPayload: change },
        });

        this.logger.log(
          `Webhook recebido: field=${field} phone_number_id=${value?.metadata?.phone_number_id ?? '-'} from=${value?.messages?.[0]?.from ?? '-'}`,
        );

        if (field !== 'messages') continue;

        const phoneNumberId = value?.metadata?.phone_number_id;
        const contactName = value?.contacts?.[0]?.profile?.name;

        // 1. MENSAGENS RECEBIDAS
        for (const msg of value?.messages ?? []) {
          const waId = msg.from;
          const bodyText = msg.text?.body ?? msg.caption ?? `[${msg.type}]`;

          const conversation = await this.upsertConversation({
            wabaId,
            phoneNumberId,
            waId,
            contactName,
          });

          // Evita duplicar se a Meta reenviar
          await this.prismaService.message.upsert({
            where: { wabaMessageId: msg.id },
            create: {
              conversationId: conversation.id,
              wabaMessageId: msg.id,
              direction: 'INBOUND',
              type: msg.type,
              body: bodyText,
              rawPayload: msg,
            },
            update: {},
          });

          await this.prismaService.conversation.update({
            where: { id: conversation.id },
            data: {
              lastMessageAt: new Date(),
              contactName: contactName ?? undefined,
            },
          });
        }

        // 2. STATUS das mensagens QUE VOCÊ ENVIOU (sent/delivered/read/failed)
        for (const st of value?.statuses ?? []) {
          const { count } = await this.prismaService.message.updateMany({
            where: { wabaMessageId: st.id },
            data: { status: st.status },
          });

          if (count === 0) {
            console.warn(
              '[webhook] status para mensagem não encontrada',
              st.id,
            );
          }
        }
      }
    }
  }

  private async upsertConversation(data: {
    wabaId: string;
    phoneNumberId: string;
    waId: string;
    contactName?: string;
  }) {
    // Acha o dono do número pra vincular userId
    const account = await this.prismaService.whatsappAccount.findFirst({
      where: { phoneNumberId: data.phoneNumberId },
    });

    return this.prismaService.conversation.upsert({
      where: {
        phoneNumberId_waId: {
          phoneNumberId: data.phoneNumberId,
          waId: data.waId,
        },
      },
      create: {
        userId: account?.userId ?? 'unknown',
        wabaId: data.wabaId,
        phoneNumberId: data.phoneNumberId,
        waId: data.waId,
        contactName: data.contactName,
      },
      update: {},
    });
  }
}
