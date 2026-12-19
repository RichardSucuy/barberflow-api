import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MovementType, Period, Prisma } from '@prisma/client';

interface MovementAmountEntry {
  type: MovementType;
  amount: Prisma.Decimal;
  deletedAt?: Date | null;
}

interface PeriodSnapshotDecimals {
  totalIncome: Prisma.Decimal;
  totalAdvance: Prisma.Decimal;
  totalLocalExpense: Prisma.Decimal;
  totalPocketLoan: Prisma.Decimal;
  workerShare: Prisma.Decimal;
  ownerShare: Prisma.Decimal;
  netPayment: Prisma.Decimal;
  cashInBox: Prisma.Decimal;
  ownerTakesFromCash: Prisma.Decimal;
}

type PeriodSnapshotSource = Pick<
  Period,
  | 'totalIncome'
  | 'totalAdvance'
  | 'totalLocalExpense'
  | 'totalPocketLoan'
  | 'workerShare'
  | 'ownerShare'
  | 'netPayment'
  | 'cashInBox'
  | 'ownerTakesFromCash'
>;

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class PeriodsService {
  constructor(private readonly prisma: PrismaService) {}

  private calculatePeriodSummaryDecimals(
    movements: MovementAmountEntry[],
  ): PeriodSnapshotDecimals {
    const zero = new Prisma.Decimal(0);
    const activeMovements = movements.filter((m) => m.deletedAt == null);

    const totalIncome = activeMovements
      .filter((m) => m.type === 'INCOME')
      .reduce((sum, m) => sum.add(m.amount), zero)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const totalAdvance = activeMovements
      .filter((m) => m.type === 'ADVANCE')
      .reduce((sum, m) => sum.add(m.amount), zero)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const totalLocalExpense = activeMovements
      .filter((m) => m.type === 'LOCAL_EXPENSE')
      .reduce((sum, m) => sum.add(m.amount), zero)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const totalPocketLoan = activeMovements
      .filter((m) => m.type === 'POCKET_LOAN')
      .reduce((sum, m) => sum.add(m.amount), zero)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const workerShare = totalIncome
      .div(2)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const ownerShare = totalIncome.minus(workerShare);
    const netPayment = workerShare
      .minus(totalAdvance)
      .plus(totalPocketLoan)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const cashInBox = totalIncome
      .minus(totalAdvance)
      .minus(totalLocalExpense)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const ownerTakesFromCash = cashInBox
      .minus(netPayment)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
      totalIncome,
      totalAdvance,
      totalLocalExpense,
      totalPocketLoan,
      workerShare,
      ownerShare,
      netPayment,
      cashInBox,
      ownerTakesFromCash,
    };
  }

  private serializeSummary(summary: PeriodSnapshotDecimals) {
    return {
      totalIncome: summary.totalIncome.toNumber(),
      totalAdvance: summary.totalAdvance.toNumber(),
      totalLocalExpense: summary.totalLocalExpense.toNumber(),
      totalPocketLoan: summary.totalPocketLoan.toNumber(),
      workerShare: summary.workerShare.toNumber(),
      ownerShare: summary.ownerShare.toNumber(),
      netPayment: summary.netPayment.toNumber(),
      cashInBox: summary.cashInBox.toNumber(),
      ownerTakesFromCash: summary.ownerTakesFromCash.toNumber(),
    };
  }

  private calculatePeriodSummary(movements: MovementAmountEntry[]) {
    return this.serializeSummary(this.calculatePeriodSummaryDecimals(movements));
  }

  private hasCompleteSnapshot(
    period: PeriodSnapshotSource,
  ): period is PeriodSnapshotDecimals {
    return (
      period.totalIncome !== null &&
      period.totalAdvance !== null &&
      period.totalLocalExpense !== null &&
      period.totalPocketLoan !== null &&
      period.workerShare !== null &&
      period.ownerShare !== null &&
      period.netPayment !== null &&
      period.cashInBox !== null &&
      period.ownerTakesFromCash !== null
    );
  }

  async getOrCreateOpenPeriod(userId: string) {
    const existing = await this.prisma.period.findFirst({
      where: {
        userId,
        status: 'OPEN',
      },
    });

    if (existing) {
      return existing;
    }

    try {
      return await this.prisma.period.create({
        data: { userId },
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error)) {
        const concurrentPeriod = await this.prisma.period.findFirst({
          where: {
            userId,
            status: 'OPEN',
          },
        });
        if (concurrentPeriod) {
          return concurrentPeriod;
        }
      }
      throw error;
    }
  }

  async findClosedByUser(userId: string, page: number = 1, limit: number = 10) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const skip = (safePage - 1) * safeLimit;

    const [periods, total] = await Promise.all([
      this.prisma.period.findMany({
        where: {
          userId,
          status: 'CLOSED',
        },
        orderBy: { closedAt: 'desc' },
        skip,
        take: safeLimit,
        select: {
          id: true,
          closedAt: true,
          totalIncome: true,
          totalAdvance: true,
          totalLocalExpense: true,
          totalPocketLoan: true,
          workerShare: true,
          ownerShare: true,
          netPayment: true,
          cashInBox: true,
          ownerTakesFromCash: true,
        },
      }),
      this.prisma.period.count({
        where: { userId, status: 'CLOSED' },
      }),
    ]);

    const legacyPeriodIds = periods
      .filter((period) => period.totalIncome === null || !this.hasCompleteSnapshot(period))
      .map((period) => period.id);

    const movementsByPeriodId = new Map<string, MovementAmountEntry[]>();

    if (legacyPeriodIds.length > 0) {
      const legacyMovements = await this.prisma.cashMovement.findMany({
        where: {
          periodId: { in: legacyPeriodIds },
          userId,
          deletedAt: null,
        },
        select: {
          periodId: true,
          type: true,
          amount: true,
        },
      });

      for (const mov of legacyMovements) {
        if (!mov.periodId) continue;
        const list = movementsByPeriodId.get(mov.periodId) ?? [];
        list.push({ type: mov.type, amount: mov.amount });
        movementsByPeriodId.set(mov.periodId, list);
      }
    }

    const data = periods.map((period) => {
      const summary =
        period.totalIncome !== null && this.hasCompleteSnapshot(period)
          ? this.serializeSummary(period)
          : this.calculatePeriodSummary(movementsByPeriodId.get(period.id) ?? []);

      return {
        id: period.id,
        closedAt: period.closedAt,
        ...summary,
      };
    });

    return {
      data,
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async closePeriod(userId: string, periodId: string) {
    return this.prisma.$transaction(async (tx) => {
      const period = await tx.period.findUnique({
        where: { id: periodId },
        include: {
          cashMovements: {
            where: { deletedAt: null },
          },
        },
      });

      if (!period) {
        throw new NotFoundException('Periodo no encontrado');
      }

      if (period.userId !== userId) {
        throw new ForbiddenException('No autorizado');
      }

      if (period.status === 'CLOSED') {
        throw new BadRequestException('El periodo ya está cerrado');
      }

      const snapshotDecimals = this.calculatePeriodSummaryDecimals(
        period.cashMovements,
      );

      const updated = await tx.period.updateMany({
        where: {
          id: periodId,
          userId,
          status: 'OPEN',
        },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          ...snapshotDecimals,
        },
      });

      if (updated.count === 0) {
        throw new BadRequestException('El periodo ya está cerrado');
      }

      return {
        periodId,
        ...this.serializeSummary(snapshotDecimals),
      };
    });
  }

  async findByUser(userId: string) {
    return this.prisma.period.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(userId: string, periodId: string) {
    const period = await this.prisma.period.findFirst({
      where: {
        id: periodId,
        userId,
      },
      include: {
        cashMovements: {
          where: { deletedAt: null },
          orderBy: { effectiveDate: 'asc' },
        },
      },
    });

    if (!period) {
      throw new NotFoundException('Periodo no encontrado');
    }

    const summary =
      period.status === 'CLOSED' && this.hasCompleteSnapshot(period)
        ? this.serializeSummary(period)
        : this.calculatePeriodSummary(period.cashMovements);

    return {
      ...period,
      cashMovements: period.cashMovements.map((movement) => ({
        ...movement,
        amount: movement.amount.toNumber(),
        effectiveDate: movement.effectiveDate.toISOString(),
      })),
      ...summary,
    };
  }
}
