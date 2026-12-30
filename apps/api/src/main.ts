import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { jwtSecret } from './common/utils/secret';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const isProd = process.env.NODE_ENV === 'production';
  jwtSecret(); // fail closed at startup in production if the secret is weak/missing
  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  app.setGlobalPrefix('api/v1');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-origin' } }));
  app.use(cookieParser());

  // Only trust X-Forwarded-For when explicitly configured (behind nginx);
  // otherwise req.ip (rate limiting / audit) could be spoofed by clients.
  if (process.env.TRUST_PROXY) {
    const expressApp = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void };
    const v = process.env.TRUST_PROXY;
    expressApp.set('trust proxy', v === 'true' ? true : Number.isNaN(Number(v)) ? v : Number(v));
  }

  // Never wildcard-with-credentials: '*' entries are dropped, not reflected.
  const origins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',').map((o) => o.trim()).filter((o) => o && o !== '*');
  app.enableCors({ origin: origins, credentials: true });

  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  }));

  // Uploaded documents are NOT served statically: they contain student/staff
  // PII and are only available via the authenticated, authorized
  // GET /api/v1/documents/:id/download endpoint.

  // Swagger exposes the full API surface: off in production unless opted in.
  const swaggerEnabled = !isProd || process.env.SWAGGER_ENABLED === 'true';
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('School Management ERP API')
      .setDescription('Enterprise School Management ERP — NestJS + Prisma + PostgreSQL. Auth via httpOnly cookies or Bearer token.')
      .setVersion('1.0.0')
      .addBearerAuth()
      .addCookieAuth('access_token')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.PORT || 4000);
  await app.listen(port);
  logger.log(JSON.stringify({ msg: 'api_started', port, basePath: '/api/v1', swagger: swaggerEnabled ? '/api/docs' : 'disabled', corsOrigins: origins }));
}

void bootstrap();
