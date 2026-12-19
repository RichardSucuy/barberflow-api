import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMovementDto } from './dto/create-movement.dto';
import { UpdateMovementDto } from './dto/update-movement.dto';
import { Prisma, CashMovement } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { BUSINESS_TIMEZONE } from '../config/timezone.config';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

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

  private normalizeEffectiveDate(rawDate: string): Date {
    const normalized = DATE_ONLY_REGEX.test(rawDate)
      ? fromZonedTime(`${rawDate}T00:00:00`, BUSINESS_TIMEZONE)
      : new Date(rawDate);

    if (Number.isNaN(normalized.getTime())) {
      throw new BadRequestException('Fecha efectiva inválida');
    }

    return normalized;
  }

  private async getOrCreateOpenPeriod(userId: string) {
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

  async create(userId: string, dto: CreateMovementDto) {
    const openPeriod = await this.getOrCreateOpenPeriod(userId);
    const utcDate = this.normalizeEffectiveDate(dto.effectiveDate);

    const movement = await this.prisma.cashMovement.create({
      data: {
        userId,
        periodId: openPeriod.id,
        type: dto.type,
        amount: new Prisma.Decimal(dto.amount),
        effectiveDate: utcDate,
        description: dto.description,
      },
    });

    return this.serializeMovement(movement);
  }

  async update(userId: string, movementId: string, dto: UpdateMovementDto) {
    const hasEditableField =
      dto.type !== undefined ||
      dto.amount !== undefined ||
      dto.effectiveDate !== undefined ||
      dto.description !== undefined;

    if (!hasEditableField) {
      throw new BadRequestException(
        'Debe proporcionar al menos un campo editable (type, amount, effectiveDate, description)',
      );
    }

    const existing = await this.prisma.cashMovement.findFirst({
      where: {
        id: movementId,
        userId,
        deletedAt: null,
      },
      include: {
        period: {
          select: { status: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Movimiento no encontrado');
    }

    if (existing.period?.status === 'CLOSED') {
      throw new BadRequestException(
        'No se puede modificar un movimiento de un periodo cerrado',
      );
    }

    const data: Prisma.CashMovementUpdateInput = {};
    if (dto.type !== undefined) {
      data.type = dto.type;
    }
    if (dto.amount !== undefined) {
      data.amount = new Prisma.Decimal(dto.amount);
    }
    if (dto.effectiveDate !== undefined) {
      data.effectiveDate = this.normalizeEffectiveDate(dto.effectiveDate);
    }
    if (dto.description !== undefined) {
      data.description = dto.description;
    }

    const updated = await this.prisma.cashMovement.update({
      where: { id: existing.id },
      data,
    });

    return this.serializeMovement(updated);
  }

  async remove(userId: string, movementId: string) {
    const existing = await this.prisma.cashMovement.findFirst({
      where: {
        id: movementId,
        userId,
        deletedAt: null,
      },
      include: {
        period: {
          select: { status: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Movimiento no encontrado');
    }

    if (existing.period?.status === 'CLOSED') {
      throw new BadRequestException(
        'No se puede eliminar un movimiento de un periodo cerrado',
      );
    }

    const deletedAt = new Date();
    const deleted = await this.prisma.cashMovement.update({
      where: { id: existing.id },
      data: { deletedAt },
    });

    return {
      id: deleted.id,
      deleted: true,
      deletedAt: (deleted.deletedAt ?? deletedAt).toISOString(),
    };
  }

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
        userId,
        deletedAt: null,
      },
      orderBy: { effectiveDate: 'desc' },
    });

    return movements.map((mov) => this.serializeMovement(mov));
  }

  async findByUser(userId: string) {
    const movements = await this.prisma.cashMovement.findMany({
      where: {
        userId,
        deletedAt: null,
      },
      orderBy: { effectiveDate: 'desc' },
    });

    return movements.map((mov) => this.serializeMovement(mov));
  }

  async findByPeriod(userId: string, periodId: string) {
    const period = await this.prisma.period.findFirst({
      where: {
        id: periodId,
        userId,
      },
      select: { id: true },
    });

    if (!period) {
      throw new NotFoundException('Periodo no encontrado');
    }

    const movements = await this.prisma.cashMovement.findMany({
      where: {
        periodId,
        userId,
        deletedAt: null,
      },
      orderBy: { effectiveDate: 'asc' },
    });

    return movements.map((mov) => this.serializeMovement(mov));
  }
}
