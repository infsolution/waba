import { Controller, Post, Body, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MetaAuthService } from './meta-auth.service';
import { ExchangeCodeDto } from './dto/exchange-code.dto';

@Controller('auth')
export class MetaAuthController {
  constructor(private readonly metaAuthService: MetaAuthService) {}

  @UseGuards(JwtAuthGuard)
  @Post('exchange-code')
  async exchangeCode(@Body() dto: ExchangeCodeDto, @Request() req: any) {
    // Ajuste conforme seu JwtStrategy: req.user.sub ou req.user.id ou req.user.userId
    const userId = req.user?.id;
    return this.metaAuthService.exchangeCode(dto, userId);
  }
}
