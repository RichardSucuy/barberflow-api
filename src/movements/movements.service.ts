import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { Prisma, CashMovement } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { BUSINESS_TIMEZONE } from '../config/timezone.config';

@Injectable()
export class MovementsService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeMovement(movement: CashMovement) {
    return {
      ...movement,
      amount: movement.amount.toNumber(),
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

    // ✅ Interpretar fecha en timezone de Ecuador
    const dateInBusinessTz = `${dto.effectiveDate}T00:00:00`;
    const utcDate = fromZonedTime(dateInBusinessTz, BUSINESS_TIMEZONE);

    const movement = await this.prisma.cashMovement.create({
      data: {
        userId,
        periodId: openPeriod.id,
        type: dto.type,
        amount: new Prisma.Decimal(dto.amount),
        effectiveDate: utcDate, // ✅ Fecha normalizada
        description: dto.description,
      },
    });

    return this.serializeMovement(movement);
  }


  // ✨ NUEVO: Movimientos solo del periodo actual
  async findByCurrentPeriod(userId: string) {
    const openPeriod = await this.prisma.period.findFirst({
      where: {
        userId,
        status: 'OPEN',
      },
    });

    if (!openPeriod) {
      return [];
    }

    const movements = await this.prisma.cashMovement.findMany({
      where: { 
        periodId: openPeriod.id,
      },
      orderBy: { effectiveDate: 'desc' },
    });

    return movements.map(mov => this.serializeMovement(mov));
  }

  async findByUser(userId: string) {
    const movements = await this.prisma.cashMovement.findMany({
      where: { userId },
      orderBy: { effectiveDate: 'desc' },
    });

    return movements.map(mov => this.serializeMovement(mov));
  }

  async findByPeriod(periodId: string) {
    const movements = await this.prisma.cashMovement.findMany({
      where: { periodId },
      orderBy: { effectiveDate: 'asc' },
    });

    return movements.map(mov => this.serializeMovement(mov));
  }
}