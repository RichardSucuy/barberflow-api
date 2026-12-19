import { Test, TestingModule } from '@nestjs/testing';
import { HttpException, HttpStatus } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AssistantQuotaService,
  DAILY_QUOTA_ERROR_MESSAGE,
  DAILY_TEXT_QUOTA_LIMIT,
  MINUTE_QUOTA_ERROR_MESSAGE,
  MINUTE_QUOTA_LIMIT,
} from './assistant-quota.service';

describe('AssistantQuotaService', () => {
  let service: AssistantQuotaService;

  // Simula la tabla AssistantQuota con la misma semántica SQL CASE WHEN expiresAt <= NOW()
  const store = new Map<string, { count: number; expiresAt: Date }>();

  const prismaMock = {
    $queryRaw: jest.fn(
      async (
        _strings: TemplateStringsArray,
        key: string,
        expiresAt: Date,
        nowDate: Date,
      ): Promise<Array<{ count: number }>> => {
        const now = nowDate.getTime();
        const existing = store.get(key);
        if (!existing || existing.expiresAt.getTime() <= now) {
          store.set(key, { count: 1, expiresAt });
          return [{ count: 1 }];
        }
        const nextCount = existing.count + 1;
        store.set(key, { count: nextCount, expiresAt: existing.expiresAt });
        return [{ count: nextCount }];
      },
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    store.clear();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssistantQuotaService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<AssistantQuotaService>(AssistantQuotaService);
  });

  it('should reset an expired quota window (expiresAt < now) back to count = 1 and allow requests again', async () => {
    store.set('minute:u1', {
      count: MINUTE_QUOTA_LIMIT + 5,
      expiresAt: new Date(Date.now() - 5_000),
    });
    store.set('day:u1:text', {
      count: DAILY_TEXT_QUOTA_LIMIT + 10,
      expiresAt: new Date(Date.now() - 60_000),
    });

    await expect(service.consumeTextQuota('u1')).resolves.toBeUndefined();

    expect(store.get('minute:u1')?.count).toBe(1);
    expect(store.get('day:u1:text')?.count).toBe(1);
  });

  it('should throw 429 with minute-specific message when minute quota is exceeded', async () => {
    store.set('minute:u1', {
      count: MINUTE_QUOTA_LIMIT,
      expiresAt: new Date(Date.now() + 30_000),
    });

    await expect(service.consumeTextQuota('u1')).rejects.toThrow(
      new HttpException(MINUTE_QUOTA_ERROR_MESSAGE, HttpStatus.TOO_MANY_REQUESTS),
    );
  });

  it('should throw 429 with daily-specific message when daily quota is exceeded', async () => {
    store.set('minute:u1', {
      count: 1,
      expiresAt: new Date(Date.now() + 30_000),
    });
    store.set('day:u1:text', {
      count: DAILY_TEXT_QUOTA_LIMIT,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    await expect(service.consumeTextQuota('u1')).rejects.toThrow(
      new HttpException(DAILY_QUOTA_ERROR_MESSAGE, HttpStatus.TOO_MANY_REQUESTS),
    );
  });
});
