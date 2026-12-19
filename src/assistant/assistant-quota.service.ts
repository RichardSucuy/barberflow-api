import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export const MINUTE_QUOTA_LIMIT = 10;
export const MINUTE_QUOTA_TTL_MS = 60 * 1000;

export const DAILY_TEXT_QUOTA_LIMIT = 50;
export const DAILY_AUDIO_QUOTA_LIMIT = 15;
export const DAILY_QUOTA_TTL_MS = 24 * 60 * 60 * 1000;

export const MINUTE_QUOTA_ERROR_MESSAGE =
  'Demasiadas consultas seguidas. Espera un minuto e intenta de nuevo.';
export const DAILY_QUOTA_ERROR_MESSAGE =
  'Alcanzaste el límite diario del asistente. Intenta nuevamente mañana.';

@Injectable()
export class AssistantQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  private async consumeBucket(
    key: string,
    limit: number,
    ttlMs: number,
    errorMessage: string,
  ): Promise<void> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);

    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "AssistantQuota" ("key", "count", "expiresAt", "updatedAt")
      VALUES (${key}, 1, ${expiresAt}, ${now})
      ON CONFLICT ("key") DO UPDATE
      SET
        "count" = CASE
          WHEN "AssistantQuota"."expiresAt" <= ${now} THEN 1
          ELSE "AssistantQuota"."count" + 1
        END,
        "expiresAt" = CASE
          WHEN "AssistantQuota"."expiresAt" <= ${now} THEN EXCLUDED."expiresAt"
          ELSE "AssistantQuota"."expiresAt"
        END,
        "updatedAt" = ${now}
      RETURNING "count"
    `;

    const currentCount = Number(rows[0]?.count ?? 0);
    if (currentCount > limit) {
      throw new HttpException(errorMessage, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  async consumeTextQuota(userId: string): Promise<void> {
    await this.consumeBucket(
      `minute:${userId}`,
      MINUTE_QUOTA_LIMIT,
      MINUTE_QUOTA_TTL_MS,
      MINUTE_QUOTA_ERROR_MESSAGE,
    );
    await this.consumeBucket(
      `day:${userId}:text`,
      DAILY_TEXT_QUOTA_LIMIT,
      DAILY_QUOTA_TTL_MS,
      DAILY_QUOTA_ERROR_MESSAGE,
    );
  }

  async consumeAudioQuota(userId: string): Promise<void> {
    await this.consumeBucket(
      `minute:${userId}`,
      MINUTE_QUOTA_LIMIT,
      MINUTE_QUOTA_TTL_MS,
      MINUTE_QUOTA_ERROR_MESSAGE,
    );
    await this.consumeBucket(
      `day:${userId}:audio`,
      DAILY_AUDIO_QUOTA_LIMIT,
      DAILY_QUOTA_TTL_MS,
      DAILY_QUOTA_ERROR_MESSAGE,
    );
  }
}
