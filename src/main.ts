import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit'; // Otimizado: Named import para evitar o WRN_ERL_DEPRECATED_DEFAULT_EXPORT
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  // Otimizado: Tipando o app e passando a configuração de proxy diretamente na criação
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: true,
    rawBody: true,
  });

  // Ativa o trust proxy diretamente no Express integrado do NestJS antes de qualquer middleware
  app.set('trust proxy', 1);

  const configService = app.get(ConfigService);

  app.enableCors({
    origin: 'https://app.clsdev.shop',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.use(helmet());

  app.use(
    rateLimit({
      windowMs: Number(configService.get<string>('rateLimit.ttl') || 60) * 1000, // Garantindo que seja número e convertido para milissegundos
      limit: Number(configService.get<string>('rateLimit.limit') || 100), // Otimizado: 'max' mudou para 'limit' nas versões mais recentes
      message: { statusCode: 429, message: 'Too many requests' },
    }),
  );

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  app.setGlobalPrefix('v1');

  const port = configService.get<number>('port') || 3000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
}
bootstrap();
