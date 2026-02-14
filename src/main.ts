import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Leer la URL permitida desde las variables de entorno
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

  // 1. Habilitar CORS ANTES de los pipes y el listen
  app.enableCors({
    origin: frontendUrl, // El puerto de tu Next.js
    credentials: true, // Permitir envío de cookies si lo necesitas // ¡IMPORTANTE para cookies!
    methods: 'GET,POST,PUT,DELETE',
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

