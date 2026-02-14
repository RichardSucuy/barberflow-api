import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class PeriodsService {
  constructor(private readonly prisma: PrismaService) {}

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

  async closePeriod(userId: string, periodId: string) {
    const period = await this.prisma.period.findUnique({
      where: { id: periodId },
      include: { cashMovements: true },
    });

    if (!period) {
      throw new NotFoundException('Periodo no encontrado');
    }

    if (period.userId !== userId) {
      throw new BadRequestException('No autorizado');
    }

    if (period.status === 'CLOSED') {
      throw new BadRequestException('El periodo ya está cerrado');
    }

    const movements = period.cashMovements;

    const totalIncome = movements
      .filter(m => m.type === 'INCOME')
      .reduce((sum, m) => sum.add(m.amount), new Prisma.Decimal(0));

    const totalAdvance = movements
      .filter(m => m.type === 'ADVANCE')
      .reduce((sum, m) => sum.add(m.amount), new Prisma.Decimal(0));

    const totalLocalExpense = movements
      .filter(m => m.type === 'LOCAL_EXPENSE')
      .reduce((sum, m) => sum.add(m.amount), new Prisma.Decimal(0));

    const totalPocketLoan = movements
      .filter(m => m.type === 'POCKET_LOAN')
      .reduce((sum, m) => sum.add(m.amount), new Prisma.Decimal(0));

    const workerShare = totalIncome.div(2);
    const ownerShare = totalIncome.div(2);
    const netPayment = workerShare.sub(totalAdvance).add(totalPocketLoan);

    const cashInBox = totalIncome.sub(totalAdvance).sub(totalLocalExpense);
    const ownerTakesFromCash = cashInBox.sub(netPayment);

    await this.prisma.period.update({
      where: { id: periodId },
      data: {
        status: 'CLOSED',
        closedAt: new Date(),
      },
    });

    return {
      periodId,
      totalIncome: totalIncome.toNumber(),
      totalAdvance: totalAdvance.toNumber(),
      totalLocalExpense: totalLocalExpense.toNumber(),
      totalPocketLoan: totalPocketLoan.toNumber(),
      workerShare: workerShare.toNumber(),
      ownerShare: ownerShare.toNumber(),
      netPayment: netPayment.toNumber(),
      cashInBox : cashInBox.toNumber(),
      ownerTakesFromCash: ownerTakesFromCash.toNumber(),
    };
  }

  async findByUser(userId: string) {
    return this.prisma.period.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(periodId: string) {
    return this.prisma.period.findUnique({
      where: { id: periodId },
      include: { cashMovements: true },
    });
  }
}