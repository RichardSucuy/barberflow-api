import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { Prisma } from '@prisma/client';

@Injectable()
export class MovementsService {
  constructor(private readonly prisma: PrismaService) {}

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

    return this.prisma.cashMovement.create({
      data: {
        userId,
        periodId: openPeriod.id,
        type: dto.type,
        amount: new Prisma.Decimal(dto.amount), // Prisma aceptará el number aquí y lo convertirá a Decimal(10,2)
        effectiveDate: new Date(dto.effectiveDate),
        description: dto.description,
      },
    });
  }  

  async findByUser(userId: string) {
    return this.prisma.cashMovement.findMany({
      where: { userId },
      orderBy: { effectiveDate: 'desc' },
    });
  }

  async findByPeriod(periodId: string) {
    return this.prisma.cashMovement.findMany({
      where: { periodId },
      orderBy: { effectiveDate: 'asc' },
    });
  }
}