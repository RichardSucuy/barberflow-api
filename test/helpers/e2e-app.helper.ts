import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import {
  AI_PROVIDER,
  AiProvider,
} from '../../src/assistant/interfaces/ai-provider.interface';
import { buildCorsOptions } from '../../src/config/cors.config';
import { PrismaService } from '../../src/prisma/prisma.service';
import { assertSafeTestDatabaseUrl } from '../e2e-env.setup';

export function createDeterministicAiProviderMock(): jest.Mocked<AiProvider> {
  return {
    transcribeAudio: jest.fn(async () => 'Corte de 15 dólares'),
    interpretText: jest.fn(async () => ({
      operation: 'question' as const,
      message: '¿Qué movimiento deseas registrar?',
    })),
  };
}

export async function createE2eApp(): Promise<{
  app: INestApplication<App>;
  prisma: PrismaService;
  aiProviderMock: jest.Mocked<AiProvider>;
}> {
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL);

  const aiProviderMock = createDeterministicAiProviderMock();

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(AI_PROVIDER)
    .useValue(aiProviderMock)
    .compile();

  const configService = moduleFixture.get(ConfigService);
  assertSafeTestDatabaseUrl(configService.get<string>('DATABASE_URL'));

  const app = moduleFixture.createNestApplication<INestApplication<App>>();

  // Misma configuración CORS y ValidationPipe que src/main.ts
  app.enableCors(buildCorsOptions(process.env.FRONTEND_URL));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  await app.init();

  const prisma = app.get(PrismaService);
  return { app, prisma, aiProviderMock };
}

export async function cleanDatabase(prisma: PrismaService): Promise<void> {
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL);

  await prisma.cashMovement.deleteMany();
  await prisma.period.deleteMany();
  await prisma.assistantProposal.deleteMany();
  await prisma.assistantQuota.deleteMany();
  await prisma.user.deleteMany();
}
