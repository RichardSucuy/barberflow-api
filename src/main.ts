import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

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

  // Swagger / OpenAPI expuesto únicamente fuera de producción
  if (process.env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('BarberFlow API')
      .setDescription(
        'API para gestión financiera de barberías: autenticación JWT/Google, periodos de caja 50/50 y movimientos auditables.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  await app.listen(process.env.PORT ?? process.env.APP_PORT ?? 3001);
}
bootstrap();
