import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ConversationsService } from './conversations.service';

@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  list(
    @Req() req: { user: { id: string } },
    @Query('phoneNumberId') phoneNumberId?: string,
  ) {
    return this.conversationsService.list(req.user.id, phoneNumberId);
  }

  @Get(':id/messages')
  @UseGuards(JwtAuthGuard)
  messages(@Param('id') id: string, @Req() req: { user: { id: string } }) {
    return this.conversationsService.messages(req.user.id, id);
  }
}
