import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MovementsService } from './movements.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMovementDto, MAX_MOVEMENT_AMOUNT } from './dto/create-movement.dto';

describe('MovementsService', () => {
  let service: MovementsService;

  const prismaMock = {
    period: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    cashMovement: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MovementsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<MovementsService>(MovementsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should throw NotFoundException if period does not belong to user (IDOR protection)', async () => {
    prismaMock.period.findFirst.mockResolvedValue(null);

    await expect(service.findByPeriod('user-1', 'period-other')).rejects.toThrow(
      NotFoundException,
    );
    expect(prismaMock.cashMovement.findMany).not.toHaveBeenCalled();
  });

  it('should accept both date-only (YYYY-MM-DD) and full ISO timestamps', async () => {
    prismaMock.period.findFirst.mockResolvedValue({ id: 'p1', userId: 'u1', status: 'OPEN' });
    prismaMock.cashMovement.create.mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'm1',
        ...data,
        amount: new Prisma.Decimal(15),
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

    const resDateOnly = await service.create('u1', {
      type: MovementType.INCOME,
      amount: 15,
      effectiveDate: '2026-02-14',
    });
    expect(resDateOnly.effectiveDate).toBe('2026-02-14T05:00:00.000Z');

    const resFullIso = await service.create('u1', {
      type: MovementType.INCOME,
      amount: 15,
      effectiveDate: '2026-02-14T15:30:00.000Z',
    });
    expect(resFullIso.effectiveDate).toBe('2026-02-14T15:30:00.000Z');
  });

  it('should recover from Prisma P2002 race condition when creating open period in create()', async () => {
    const concurrentOpen = { id: 'p-concurrent', userId: 'u1', status: 'OPEN' };
    prismaMock.period.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(concurrentOpen);
    prismaMock.period.create.mockRejectedValue({ code: 'P2002' });
    prismaMock.cashMovement.create.mockResolvedValue({
      id: 'm-race',
      userId: 'u1',
      periodId: 'p-concurrent',
      type: MovementType.INCOME,
      amount: new Prisma.Decimal(20),
      effectiveDate: new Date('2026-02-14T05:00:00.000Z'),
      description: 'Corte',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.create('u1', {
      type: MovementType.INCOME,
      amount: 20,
      effectiveDate: '2026-02-14',
      description: 'Corte',
    });

    expect(result.periodId).toBe('p-concurrent');
    expect(prismaMock.period.findFirst).toHaveBeenCalledTimes(2);
  });

  it('should reject CreateMovementDto amount above MAX_MOVEMENT_AMOUNT', async () => {
    const dto = plainToInstance(CreateMovementDto, {
      type: MovementType.INCOME,
      amount: MAX_MOVEMENT_AMOUNT + 0.01,
      effectiveDate: '2026-02-14',
    });

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'amount')).toBe(true);
  });
});
