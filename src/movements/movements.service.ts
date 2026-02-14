import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { Prisma, CashMovement } from '@prisma/client';

@Injectable()
export class MovementsService {
  constructor(private readonly prisma: PrismaService) {}

  // 👉 Helper para serializar movimientos
  private serializeMovement(movement: CashMovement) {
    return {
      ...movement,
      amount: movement.amount.toNumber(), // ← Decimal → number
      effectiveDate: movement.effectiveDate.toISOString(),
    };
  }

  async create(userId: string, dto: CreateMovementDto) {
    let openPeriod = await this.prisma.period.findFirst({
      where: {
        userId,
        status: 'OPEN',
      },
    });

    if (!openPeriod) {
      openPeriod = await this.prisma.period.create({
        data: { userId },
      });
    }

    const movement = await this.prisma.cashMovement.create({
      data: {
        userId,
        periodId: openPeriod.id,
        type: dto.type,
        amount: new Prisma.Decimal(dto.amount),
        effectiveDate: new Date(dto.effectiveDate),
        description: dto.description,
      },
    });

    // 👉 Convierte antes de devolver
    return this.serializeMovement(movement);
  }

  async findByUser(userId: string) {
    const movements = await this.prisma.cashMovement.findMany({
      where: { userId },
      orderBy: { effectiveDate: 'desc' },
    });

    // 👉 Convierte todos los movimientos
    return movements.map(mov => this.serializeMovement(mov));
  }

  async findByPeriod(periodId: string) {
    const movements = await this.prisma.cashMovement.findMany({
      where: { periodId },
      orderBy: { effectiveDate: 'asc' },
    });

    // 👉 Convierte todos los movimientos
    return movements.map(mov => this.serializeMovement(mov));
  }
}