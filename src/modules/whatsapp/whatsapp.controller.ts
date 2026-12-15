import {
  Controller,
  Post,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Req,
} from '@nestjs/common';
import { SendMessageDto } from './dto/send-message.dto';
import { RegisterPhoneDto } from './dto/register-phone.dto';
import { WhatsappService } from './whatsapp.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller()
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Post('waba/:wabaId/register')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  register(
    @Param('wabaId') wabaId: string,
    @Body() dto: RegisterPhoneDto,
    @Req() req: any,
  ) {
    return this.whatsappService.registerPhoneNumber(
      req.user.userId ?? req.user.sub ?? req.user.id,
      wabaId,
      dto.pin,
    );
  }

  @Post('waba/:phoneNumberId/messages')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  sendMessage(
    @Param('phoneNumberId') phoneNumberId: string,
    @Body() dto: SendMessageDto,
    @Req() req: any,
  ) {
    return this.whatsappService.sendMessage(
      phoneNumberId,
      dto,
      req.user.id, // ou req.user.sub, depende do seu JwtStrategy
    );
  }
}
