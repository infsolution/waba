import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../config/prisma.service';

@Injectable()
export class ConversationsService {
  constructor(private readonly prismaService: PrismaService) {}

  async list(userId: string, phoneNumberId?: string) {
    const conversations = await this.prismaService.conversation.findMany({
      where: {
        userId,
        ...(phoneNumberId ? { phoneNumberId } : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      select: {
        id: true,
        userId: true,
        wabaId: true,
        phoneNumberId: true,
        waId: true,
        contactName: true,
        lastMessageAt: true,
        createdAt: true,
        updatedAt: true,
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            direction: true,
            type: true,
            body: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    return { success: true, data: conversations };
  }

  async messages(userId: string, conversationId: string) {
    const conversation = await this.prismaService.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });

    if (!conversation) {
      throw new NotFoundException('Conversa não encontrada');
    }

    const messages = await this.prismaService.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        id: true,
        conversationId: true,
        wabaMessageId: true,
        direction: true,
        type: true,
        body: true,
        status: true,
        createdAt: true,
      },
    });

    return { success: true, data: messages };
  }
}
