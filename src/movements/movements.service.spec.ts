import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { MovementsService } from './movements.service';
import { PrismaService } from '../prisma/prisma.service';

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
});
