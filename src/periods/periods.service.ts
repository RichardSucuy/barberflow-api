import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MovementType, Prisma } from '@prisma/client';

interface MovementAmountEntry {
  type: MovementType;
  amount: Prisma.Decimal;
}

@Injectable()
export class PeriodsService {
  constructor(private readonly prisma: PrismaService) {}

  private calculatePeriodSummary(movements: MovementAmountEntry[]) {
    const zero = new Prisma.Decimal(0);

    const totalIncome = movements
      .filter((m) => m.type === 'INCOME')
      .reduce((sum, m) => sum.add(m.amount), zero);

    const totalAdvance = movements
      .filter((m) => m.type === 'ADVANCE')
      .reduce((sum, m) => sum.add(m.amount), zero);

    const totalLocalExpense = movements
      .filter((m) => m.type === 'LOCAL_EXPENSE')
      .reduce((sum, m) => sum.add(m.amount), zero);

    const totalPocketLoan = movements
      .filter((m) => m.type === 'POCKET_LOAN')
      .reduce((sum, m) => sum.add(m.amount), zero);

    const workerShare = totalIncome.div(2);
    const ownerShare = totalIncome.div(2);
    const netPayment = workerShare.sub(totalAdvance).add(totalPocketLoan);
    const cashInBox = totalIncome.sub(totalAdvance).sub(totalLocalExpense);
    const ownerTakesFromCash = cashInBox.sub(netPayment);

    return {
      totalIncome: totalIncome.toNumber(),
      totalAdvance: totalAdvance.toNumber(),
      totalLocalExpense: totalLocalExpense.toNumber(),
      totalPocketLoan: totalPocketLoan.toNumber(),
      workerShare: workerShare.toNumber(),
      ownerShare: ownerShare.toNumber(),
      netPayment: netPayment.toNumber(),
      cashInBox: cashInBox.toNumber(),
      ownerTakesFromCash: ownerTakesFromCash.toNumber(),
    };
  }

  async getOrCreateOpenPeriod(userId: string) {
    let period = await this.prisma.period.findFirst({
      where: {
        userId,
        status: 'OPEN',
      },
    });

    if (!period) {
      period = await this.prisma.period.create({
        data: { userId },
      });
    }

    return period;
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
        include: {
          cashMovements: {
            select: {
              type: true,
              amount: true,
            },
          },
        },
      }),
      this.prisma.period.count({
        where: { userId, status: 'CLOSED' },
      }),
    ]);

    const data = periods.map((period) => ({
      id: period.id,
      closedAt: period.closedAt,
      ...this.calculatePeriodSummary(period.cashMovements),
    }));

    return {
      data,
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async closePeriod(userId: string, periodId: string) {
    const period = await this.prisma.period.findUnique({
      where: { id: periodId },
      include: { cashMovements: true },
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

    const summary = this.calculatePeriodSummary(period.cashMovements);

    await this.prisma.period.update({
      where: { id: periodId },
      data: {
        status: 'CLOSED',
        closedAt: new Date(),
      },
    });

    return {
      periodId,
      ...summary,
    };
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
          orderBy: { effectiveDate: 'asc' },
        },
      },
    });

    if (!period) {
      throw new NotFoundException('Periodo no encontrado');
    }

    const summary = this.calculatePeriodSummary(period.cashMovements);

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