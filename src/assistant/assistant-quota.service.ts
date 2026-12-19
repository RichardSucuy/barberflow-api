import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const MINUTE_QUOTA_LIMIT = 10;
export const MINUTE_QUOTA_TTL_MS = 60 * 1000;

export const DAILY_TEXT_QUOTA_LIMIT = 50;
export const DAILY_AUDIO_QUOTA_LIMIT = 15;
export const DAILY_QUOTA_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AssistantQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  private async consumeBucket(
    key: string,
    limit: number,
    ttlMs: number,
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlMs);

    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "AssistantQuota" ("key", "count", "expiresAt", "updatedAt")
      VALUES (${key}, 1, ${expiresAt}, NOW())
      ON CONFLICT ("key") DO UPDATE
      SET
        "count" = CASE
          WHEN "AssistantQuota"."expiresAt" <= NOW() THEN 1
          ELSE "AssistantQuota"."count" + 1
        END,
        "expiresAt" = CASE
          WHEN "AssistantQuota"."expiresAt" <= NOW() THEN EXCLUDED."expiresAt"
          ELSE "AssistantQuota"."expiresAt"
        END,
        "updatedAt" = NOW()
      RETURNING "count"
    `;

    const currentCount = Number(rows[0]?.count ?? 0);
    if (currentCount > limit) {
      throw new HttpException(
        'Has excedido el límite de uso del asistente. Intenta nuevamente más tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async consumeTextQuota(userId: string): Promise<void> {
    await this.consumeBucket(
      `minute:${userId}`,
      MINUTE_QUOTA_LIMIT,
      MINUTE_QUOTA_TTL_MS,
    );
    await this.consumeBucket(
      `day:${userId}:text`,
      DAILY_TEXT_QUOTA_LIMIT,
      DAILY_QUOTA_TTL_MS,
    );
  }

  async consumeAudioQuota(userId: string): Promise<void> {
    await this.consumeBucket(
      `minute:${userId}`,
      MINUTE_QUOTA_LIMIT,
      MINUTE_QUOTA_TTL_MS,
    );
    await this.consumeBucket(
      `day:${userId}:audio`,
      DAILY_AUDIO_QUOTA_LIMIT,
      DAILY_QUOTA_TTL_MS,
    );
  }
}
