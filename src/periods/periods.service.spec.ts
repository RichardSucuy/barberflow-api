import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { PeriodsService } from './periods.service';
import { PrismaService } from '../prisma/prisma.service';

describe('PeriodsService', () => {
  let service: PeriodsService;

  const prismaMock = {
    period: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PeriodsService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<PeriodsService>(PeriodsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should throw NotFoundException when period does not belong to user in findById', async () => {
    prismaMock.period.findFirst.mockResolvedValue(null);

    await expect(service.findById('user-1', 'period-other')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should throw ForbiddenException when closing another user period', async () => {
    prismaMock.period.findUnique.mockResolvedValue({
      id: 'p1',
      userId: 'other-user',
      status: 'OPEN',
      cashMovements: [],
    });

    await expect(service.closePeriod('user-1', 'p1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('should compute exact Decimal settlement in findClosedByUser', async () => {
    prismaMock.period.findMany.mockResolvedValue([
      {
        id: 'p1',
        closedAt: new Date('2026-02-15T00:00:00.000Z'),
        cashMovements: [
          { type: MovementType.INCOME, amount: new Prisma.Decimal('0.10') },
          { type: MovementType.INCOME, amount: new Prisma.Decimal('0.20') },
          { type: MovementType.ADVANCE, amount: new Prisma.Decimal('0.05') },
          { type: MovementType.POCKET_LOAN, amount: new Prisma.Decimal('0.10') },
        ],
      },
    ]);
    prismaMock.period.count.mockResolvedValue(1);

    const result = await service.findClosedByUser('user-1', 1, 10);

    expect(result.total).toBe(1);
    expect(result.data[0].totalIncome).toBe(0.3);
    expect(result.data[0].workerShare).toBe(0.15);
    expect(result.data[0].netPayment).toBe(0.2);
  });
});
