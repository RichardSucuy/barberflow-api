import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CashMovement, MovementType, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { addDays } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { BUSINESS_TIMEZONE } from '../config/timezone.config';
import { CreateMovementDto } from '../movements/dto/create-movement.dto';
import { PeriodsService } from '../periods/periods.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssistantQuotaService } from './assistant-quota.service';
import { ConfirmProposalDto } from './dto/confirm-proposal.dto';
import { InterpretTextDto } from './dto/interpret-text.dto';
import { AI_PROVIDER } from './interfaces/ai-provider.interface';
import type {
  AiProvider,
  AssistantMovementIntentType,
} from './interfaces/ai-provider.interface';
import {
  UploadedAudioFile,
  validateAudioFile,
} from './utils/audio-validation.util';

const PROPOSAL_TTL_MS = 10 * 60 * 1000;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface StoredProposalMovement {
  type: MovementType | AssistantMovementIntentType;
  amount: number | null;
  description: string;
  effectiveDate: string;
}

interface StoredProposalPayload {
  movements: StoredProposalMovement[];
  message: string;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly periodsService: PeriodsService,
    private readonly quotaService: AssistantQuotaService,
    @Inject(AI_PROVIDER) private readonly aiProvider: AiProvider,
  ) {}

  private serializeMovement(movement: CashMovement) {
    return {
      ...movement,
      amount: movement.amount.toNumber(),
      effectiveDate: movement.effectiveDate.toISOString(),
    };
  }

  private normalizeEffectiveDate(rawDate: string): Date {
    const normalized = DATE_ONLY_REGEX.test(rawDate)
      ? fromZonedTime(`${rawDate}T00:00:00`, BUSINESS_TIMEZONE)
      : new Date(rawDate);

    if (Number.isNaN(normalized.getTime())) {
      throw new BadRequestException('Fecha efectiva inválida');
    }

    return normalized;
  }

  private getTodayBusinessDateIso(): string {
    return formatInTimeZone(new Date(), BUSINESS_TIMEZONE, 'yyyy-MM-dd');
  }

  private getMaxAllowedBusinessDateIso(): string {
    return formatInTimeZone(
      addDays(new Date(), 1),
      BUSINESS_TIMEZONE,
      'yyyy-MM-dd',
    );
  }

  private extractBusinessDateIso(rawDate: string): string {
    if (DATE_ONLY_REGEX.test(rawDate)) {
      return rawDate;
    }
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('Fecha efectiva inválida');
    }
    return formatInTimeZone(parsed, BUSINESS_TIMEZONE, 'yyyy-MM-dd');
  }

  private isDateBeyondTomorrow(rawDate: string, maxDateIso: string): boolean {
    return this.extractBusinessDateIso(rawDate) > maxDateIso;
  }

  private mapToMovementType(
    rawType: MovementType | AssistantMovementIntentType | string,
  ): MovementType {
    if (rawType === 'EXPENSE') {
      return MovementType.LOCAL_EXPENSE;
    }
    return rawType as MovementType;
  }

  private async validateConfirmMovements(
    rawItems: unknown[],
  ): Promise<CreateMovementDto[]> {
    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 10) {
      throw new BadRequestException(
        'La confirmación debe incluir entre 1 y 10 movimientos válidos',
      );
    }

    const validated: CreateMovementDto[] = [];
    for (const raw of rawItems) {
      if (typeof raw !== 'object' || raw === null) {
        throw new BadRequestException('Movimiento inválido en la propuesta');
      }
      const entry = raw as Record<string, unknown>;
      const candidate = plainToInstance(CreateMovementDto, {
        type:
          typeof entry.type === 'string'
            ? this.mapToMovementType(entry.type)
            : entry.type,
        amount: entry.amount,
        effectiveDate: entry.effectiveDate,
        description:
          typeof entry.description === 'string' ? entry.description : undefined,
      });

      const errors = await validate(candidate, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });

      if (errors.length > 0) {
        throw new BadRequestException(
          'Uno o más movimientos de la propuesta tienen datos inválidos o incompletos (verifica tipo, monto entre 0.01 y 100000 y fecha efectiva)',
        );
      }

      const maxDateIso = this.getMaxAllowedBusinessDateIso();
      if (this.isDateBeyondTomorrow(candidate.effectiveDate, maxDateIso)) {
        throw new BadRequestException(
          'La fecha efectiva no puede ser posterior a mañana',
        );
      }

      validated.push(candidate);
    }

    return validated;
  }

  async getQuota(userId: string) {
    return this.quotaService.getQuotaStatus(userId);
  }

  async transcribe(userId: string, file: UploadedAudioFile | undefined) {
    const { mimeType, filename } = validateAudioFile(file);
    await this.quotaService.consumeAudioQuota(userId);

    const text = await this.aiProvider.transcribeAudio(
      file!.buffer,
      mimeType,
      filename,
    );
    const quota = await this.quotaService.getQuotaSummary(userId);

    return { text, quota };
  }

  async interpret(userId: string, dto: InterpretTextDto) {
    const trimmedText = dto.text.trim();
    if (!trimmedText) {
      throw new BadRequestException('El texto no puede estar vacío');
    }

    await this.quotaService.consumeTextQuota(userId);

    const todayIso = this.getTodayBusinessDateIso();
    const maxDateIso = this.getMaxAllowedBusinessDateIso();
    const intent = await this.aiProvider.interpretText(trimmedText, todayIso);
    const quota = await this.quotaService.getQuotaSummary(userId);

    if (intent.operation === 'summary') {
      const openPeriod = await this.periodsService.getOrCreateOpenPeriod(userId);
      const detail = await this.periodsService.findById(userId, openPeriod.id);

      const serverMessage = `Resumen de caja actual: Ingresos $${detail.totalIncome.toFixed(2)}, Gastos del local $${detail.totalLocalExpense.toFixed(2)}, Efectivo en caja $${detail.cashInBox.toFixed(2)}, Pago neto $${detail.netPayment.toFixed(2)}.`;

      return {
        operation: 'summary' as const,
        periodId: detail.id,
        message: serverMessage,
        summary: {
          totalIncome: detail.totalIncome,
          totalAdvance: detail.totalAdvance,
          totalLocalExpense: detail.totalLocalExpense,
          totalPocketLoan: detail.totalPocketLoan,
          workerShare: detail.workerShare,
          ownerShare: detail.ownerShare,
          netPayment: detail.netPayment,
          cashInBox: detail.cashInBox,
          ownerTakesFromCash: detail.ownerTakesFromCash,
        },
        quota,
      };
    }

    if (intent.operation === 'propose_movements') {
      const normalizedMovements: StoredProposalMovement[] = intent.movements.map(
        (m) => ({
          type: this.mapToMovementType(m.type),
          amount: m.amount,
          description: m.description,
          effectiveDate: m.effectiveDate ?? todayIso,
        }),
      );

      const hasFutureDate = normalizedMovements.some((m) =>
        this.isDateBeyondTomorrow(m.effectiveDate, maxDateIso),
      );
      if (hasFutureDate) {
        return {
          operation: 'question' as const,
          message:
            'No puedo registrar movimientos con una fecha posterior a mañana. Por favor indícame una fecha válida (hasta hoy o mañana).',
          quota,
        };
      }

      const serverMessage = `Propuesta lista (${normalizedMovements.length} movimiento(s)). Revisa y confirma para guardarlos en caja.`;
      const expiresAt = new Date(Date.now() + PROPOSAL_TTL_MS);
      const payload: StoredProposalPayload = {
        movements: normalizedMovements,
        message: serverMessage,
      };

      const proposal = await this.prisma.assistantProposal.create({
        data: {
          userId,
          status: 'PENDING',
          payload: payload as unknown as Prisma.InputJsonValue,
          expiresAt,
        },
      });

      return {
        operation: 'propose_movements' as const,
        proposalId: proposal.id,
        expiresAt: proposal.expiresAt.toISOString(),
        movements: normalizedMovements,
        message: serverMessage,
        quota,
      };
    }

    return {
      operation: 'question' as const,
      message: intent.message,
      quota,
    };
  }

  private async fetchConfirmedMovements(
    userId: string,
    resultMovementIds: Prisma.JsonValue | null,
  ) {
    const ids = Array.isArray(resultMovementIds)
      ? resultMovementIds.filter((v): v is string => typeof v === 'string')
      : [];

    if (ids.length === 0) {
      return [];
    }

    const movements = await this.prisma.cashMovement.findMany({
      where: {
        id: { in: ids },
        userId,
        deletedAt: null,
      },
      orderBy: { createdAt: 'asc' },
    });

    return movements.map((mov) => this.serializeMovement(mov));
  }

  async confirmProposal(
    userId: string,
    proposalId: string,
    dto: ConfirmProposalDto = {},
  ) {
    const proposal = await this.prisma.assistantProposal.findFirst({
      where: {
        id: proposalId,
        userId,
      },
    });

    if (!proposal) {
      throw new NotFoundException('Propuesta no encontrada');
    }

    if (proposal.status === 'DONE') {
      const existingMovements = await this.fetchConfirmedMovements(
        userId,
        proposal.resultMovementIds,
      );
      return {
        proposalId: proposal.id,
        status: 'DONE' as const,
        idempotent: true,
        movements: existingMovements,
      };
    }

    if (proposal.status === 'CANCELLED') {
      throw new BadRequestException('La propuesta fue cancelada');
    }

    if (proposal.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('La propuesta ha expirado');
    }

    const storedPayload = proposal.payload as unknown as StoredProposalPayload | null;
    const rawItems =
      dto.movements !== undefined
        ? dto.movements
        : (storedPayload?.movements ?? []);

    const validatedMovements = await this.validateConfirmMovements(rawItems);

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.assistantProposal.updateMany({
        where: {
          id: proposalId,
          userId,
          status: 'PENDING',
          expiresAt: { gte: now },
        },
        data: {
          status: 'DONE',
        },
      });

      if (claimed.count === 0) {
        const latest = await tx.assistantProposal.findFirst({
          where: { id: proposalId, userId },
        });
        if (latest?.status === 'DONE') {
          const existingMovements = await this.fetchConfirmedMovements(
            userId,
            latest.resultMovementIds,
          );
          return {
            proposalId: latest.id,
            status: 'DONE' as const,
            idempotent: true,
            movements: existingMovements,
          };
        }
        throw new BadRequestException(
          'La propuesta ya no se encuentra pendiente o ha expirado',
        );
      }

      let openPeriod = await tx.period.findFirst({
        where: {
          userId,
          status: 'OPEN',
        },
      });

      if (!openPeriod) {
        try {
          openPeriod = await tx.period.create({
            data: { userId },
          });
        } catch (error) {
          if (isPrismaUniqueConstraintError(error)) {
            openPeriod = await tx.period.findFirst({
              where: { userId, status: 'OPEN' },
            });
          }
          if (!openPeriod) {
            throw error;
          }
        }
      }

      const createdMovements: CashMovement[] = [];
      for (const item of validatedMovements) {
        const utcDate = this.normalizeEffectiveDate(item.effectiveDate);
        const created = await tx.cashMovement.create({
          data: {
            userId,
            periodId: openPeriod.id,
            type: item.type,
            amount: new Prisma.Decimal(item.amount),
            effectiveDate: utcDate,
            description: item.description,
          },
        });
        createdMovements.push(created);
      }

      const resultMovementIds = createdMovements.map((m) => m.id);
      await tx.assistantProposal.update({
        where: { id: proposalId },
        data: {
          resultMovementIds: resultMovementIds as unknown as Prisma.InputJsonValue,
        },
      });

      return {
        proposalId,
        status: 'DONE' as const,
        idempotent: false,
        movements: createdMovements.map((m) => this.serializeMovement(m)),
      };
    });
  }

  async cancelProposal(userId: string, proposalId: string) {
    const proposal = await this.prisma.assistantProposal.findFirst({
      where: {
        id: proposalId,
        userId,
      },
    });

    if (!proposal) {
      throw new NotFoundException('Propuesta no encontrada');
    }

    if (proposal.status === 'DONE') {
      throw new BadRequestException(
        'La propuesta ya fue confirmada y no puede cancelarse',
      );
    }

    if (proposal.status === 'PENDING') {
      await this.prisma.assistantProposal.update({
        where: { id: proposal.id },
        data: { status: 'CANCELLED' },
      });
    }

    return {
      proposalId: proposal.id,
      status: 'CANCELLED' as const,
    };
  }
}
