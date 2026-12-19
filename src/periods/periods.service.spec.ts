import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { PeriodsService } from './periods.service';
import { PrismaService } from '../prisma/prisma.service';

describe('PeriodsService', () => {
  let service: PeriodsService;

  const prismaMock = {
    $transaction: jest.fn(),
    period: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn(),
    },
    cashMovement: {
      findMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation((callback: (tx: typeof prismaMock) => unknown) =>
      callback(prismaMock),
    );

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

  it('should handle odd-cent rounding (15.01 -> 7.51 and 7.50) and persist all 9 snapshot columns atomically in closePeriod', async () => {
    prismaMock.period.findUnique.mockResolvedValue({
      id: 'p-odd',
      userId: 'user-1',
      status: 'OPEN',
      cashMovements: [
        { type: MovementType.INCOME, amount: new Prisma.Decimal('15.01') },
        { type: MovementType.ADVANCE, amount: new Prisma.Decimal('2.00') },
        { type: MovementType.LOCAL_EXPENSE, amount: new Prisma.Decimal('1.00') },
        { type: MovementType.POCKET_LOAN, amount: new Prisma.Decimal('0.50') },
      ],
    });
    prismaMock.period.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.closePeriod('user-1', 'p-odd');

    expect(result.totalIncome).toBe(15.01);
    expect(result.workerShare).toBe(7.51);
    expect(result.ownerShare).toBe(7.5);
    expect(result.workerShare + result.ownerShare).toBe(15.01);
    expect(result.netPayment).toBe(6.01);
    expect(result.cashInBox).toBe(12.01);
    expect(result.ownerTakesFromCash).toBe(6);

    expect(prismaMock.period.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'p-odd',
        userId: 'user-1',
        status: 'OPEN',
      },
      data: expect.objectContaining({
        status: 'CLOSED',
        closedAt: expect.any(Date),
        totalIncome: new Prisma.Decimal('15.01'),
        totalAdvance: new Prisma.Decimal('2'),
        totalLocalExpense: new Prisma.Decimal('1'),
        totalPocketLoan: new Prisma.Decimal('0.5'),
        workerShare: new Prisma.Decimal('7.51'),
        ownerShare: new Prisma.Decimal('7.5'),
        netPayment: new Prisma.Decimal('6.01'),
        cashInBox: new Prisma.Decimal('12.01'),
        ownerTakesFromCash: new Prisma.Decimal('6'),
      }),
    });
  });

  it('should reject concurrent double close when atomic updateMany returns count 0', async () => {
    prismaMock.period.findUnique.mockResolvedValue({
      id: 'p-race',
      userId: 'user-1',
      status: 'OPEN',
      cashMovements: [],
    });
    prismaMock.period.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.closePeriod('user-1', 'p-race')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should read closed periods directly from snapshot columns without querying cashMovements', async () => {
    prismaMock.period.findMany.mockResolvedValue([
      {
        id: 'p-snap',
        closedAt: new Date('2026-02-15T00:00:00.000Z'),
        totalIncome: new Prisma.Decimal('100.00'),
        totalAdvance: new Prisma.Decimal('10.00'),
        totalLocalExpense: new Prisma.Decimal('5.00'),
        totalPocketLoan: new Prisma.Decimal('2.00'),
        workerShare: new Prisma.Decimal('50.00'),
        ownerShare: new Prisma.Decimal('50.00'),
        netPayment: new Prisma.Decimal('42.00'),
        cashInBox: new Prisma.Decimal('85.00'),
        ownerTakesFromCash: new Prisma.Decimal('43.00'),
      },
    ]);
    prismaMock.period.count.mockResolvedValue(1);

    const result = await service.findClosedByUser('user-1', 1, 10);

    expect(prismaMock.cashMovement.findMany).not.toHaveBeenCalled();
    expect(result.total).toBe(1);
    expect(result.data[0]).toMatchObject({
      id: 'p-snap',
      totalIncome: 100,
      workerShare: 50,
      ownerShare: 50,
      netPayment: 42,
      cashInBox: 85,
      ownerTakesFromCash: 43,
    });
  });

  it('should fallback to live calculation in findClosedByUser when snapshot totalIncome is null', async () => {
    prismaMock.period.findMany.mockResolvedValue([
      {
        id: 'p-legacy',
        closedAt: new Date('2026-02-15T00:00:00.000Z'),
        totalIncome: null,
        totalAdvance: null,
        totalLocalExpense: null,
        totalPocketLoan: null,
        workerShare: null,
        ownerShare: null,
        netPayment: null,
        cashInBox: null,
        ownerTakesFromCash: null,
      },
    ]);
    prismaMock.period.count.mockResolvedValue(1);
    prismaMock.cashMovement.findMany.mockResolvedValue([
      { periodId: 'p-legacy', type: MovementType.INCOME, amount: new Prisma.Decimal('0.10') },
      { periodId: 'p-legacy', type: MovementType.INCOME, amount: new Prisma.Decimal('0.20') },
      { periodId: 'p-legacy', type: MovementType.ADVANCE, amount: new Prisma.Decimal('0.05') },
      { periodId: 'p-legacy', type: MovementType.POCKET_LOAN, amount: new Prisma.Decimal('0.10') },
    ]);

    const result = await service.findClosedByUser('user-1', 1, 10);

    expect(prismaMock.cashMovement.findMany).toHaveBeenCalledTimes(1);
    expect(result.data[0].totalIncome).toBe(0.3);
    expect(result.data[0].workerShare).toBe(0.15);
    expect(result.data[0].ownerShare).toBe(0.15);
    expect(result.data[0].netPayment).toBe(0.2);
  });

  it('should recover from Prisma P2002 race condition in getOrCreateOpenPeriod', async () => {
    const existingOpen = { id: 'p-open-concurrent', userId: 'user-1', status: 'OPEN' };
    prismaMock.period.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingOpen);
    prismaMock.period.create.mockRejectedValue({ code: 'P2002' });

    const result = await service.getOrCreateOpenPeriod('user-1');

    expect(result).toEqual(existingOpen);
    expect(prismaMock.period.findFirst).toHaveBeenCalledTimes(2);
  });

  it('should exclude soft-deleted movements (deletedAt != null) when calculating summaries', async () => {
    prismaMock.period.findUnique.mockResolvedValue({
      id: 'p-soft',
      userId: 'user-1',
      status: 'OPEN',
      cashMovements: [
        { type: MovementType.INCOME, amount: new Prisma.Decimal('20.00'), deletedAt: null },
        { type: MovementType.INCOME, amount: new Prisma.Decimal('500.00'), deletedAt: new Date() },
        { type: MovementType.ADVANCE, amount: new Prisma.Decimal('5.00'), deletedAt: new Date() },
      ],
    });
    prismaMock.period.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.closePeriod('user-1', 'p-soft');

    expect(result.totalIncome).toBe(20);
    expect(result.totalAdvance).toBe(0);
    expect(result.workerShare).toBe(10);
    expect(result.ownerShare).toBe(10);
    expect(result.netPayment).toBe(10);
  });
});
