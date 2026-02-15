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

  // ✨ NUEVO: Método para traer periodos cerrados con estadísticas
  // ✨ ACTUALIZADO: Método con paginación real
  async findClosedByUser(userId: string, page: number = 1, limit: number = 10) {
    const skip = (page - 1) * limit;

    // Ejecutamos ambas promesas en paralelo para ser más rápidos
    const [periods, total] = await Promise.all([
      this.prisma.period.findMany({
        where: {
          userId,
          status: 'CLOSED',
        },
        orderBy: { closedAt: 'desc' },
        skip, // 👈 Saltamos los registros de páginas anteriores
        take: limit, // 👈 Solo traemos los que necesitamos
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

    // Mapeamos los datos (Tu lógica de cálculo se mantiene igual)
    const data = periods.map(period => {
      const movements = period.cashMovements;
      // ... (aquí va toda tu lógica de reduce que ya tienes)
      const totalIncome = movements
        .filter(m => m.type === 'INCOME')
        .reduce((sum, m) => sum + Number(m.amount), 0);
      
      // Simplificando para el ejemplo, pero usa tus reducers originales aquí:
      const totalAdvance = movements.filter(m => m.type === 'ADVANCE').reduce((sum, m) => sum + Number(m.amount), 0);
      const totalLocalExpense = movements.filter(m => m.type === 'LOCAL_EXPENSE').reduce((sum, m) => sum + Number(m.amount), 0);
      const totalPocketLoan = movements.filter(m => m.type === 'POCKET_LOAN').reduce((sum, m) => sum + Number(m.amount), 0);
      const workerShare = totalIncome / 2;
      const netPayment = workerShare - totalAdvance + totalPocketLoan;

      return {
        id: period.id,
        closedAt: period.closedAt,
        totalIncome,
        workerShare,
        ownerShare: totalIncome / 2,
        netPayment,
        // ... agrega los campos restantes que ya tenías
      };
    });

    // Devolvemos un objeto con la data y el total
    return {
      data,
      total,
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
      cashInBox: cashInBox.toNumber(),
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
    const period = await this.prisma.period.findUnique({
      where: { id: periodId },
      include: { cashMovements: true },
    });

    if (!period) return null;

    const movements = period.cashMovements;

    // Realizamos los mismos cálculos que en closePeriod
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

    // Devolvemos el periodo combinado con los cálculos
    return {
      ...period,
      totalIncome: totalIncome.toNumber(),
      totalAdvance: totalAdvance.toNumber(),
      totalLocalExpense: totalLocalExpense.toNumber(),
      totalPocketLoan: totalPocketLoan.toNumber(),
      workerShare: workerShare.toNumber(),
      ownerShare: ownerShare.toNumber(),
      netPayment: netPayment.toNumber(),
    };
  }
}