import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Leer uno o varios orígenes permitidos (separados por coma) desde las variables de entorno
  const rawFrontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const allowedOrigins = rawFrontendUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  // 1. Habilitar CORS ANTES de los pipes y el listen
  app.enableCors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
    methods: 'GET,POST,PUT,PATCH,DELETE',
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
    ],
  });

  app.enableShutdownHooks();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // elimina campos no permitidos
      forbidNonWhitelisted: true, // si mandan campos extra => 400
      transform: true, // transforma payload a DTO class
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  await app.listen(process.env.PORT ?? process.env.APP_PORT ?? 3001);

}
bootstrap();

