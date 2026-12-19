import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { PeriodsService } from '../periods/periods.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssistantQuotaService } from './assistant-quota.service';
import { AssistantService } from './assistant.service';
import { AI_PROVIDER, AiProvider } from './interfaces/ai-provider.interface';

describe('AssistantService', () => {
  let service: AssistantService;

  const prismaMock = {
    $transaction: jest.fn(),
    assistantProposal: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    period: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    cashMovement: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const periodsServiceMock = {
    getOrCreateOpenPeriod: jest.fn(),
    findById: jest.fn(),
  };

  const quotaServiceMock = {
    consumeAudioQuota: jest.fn(),
    consumeTextQuota: jest.fn(),
    getQuotaStatus: jest.fn(),
    getQuotaSummary: jest.fn(),
  };

  const defaultQuotaSummary = {
    audioRemaining: 15,
    audioLimit: 15,
    textRemaining: 49,
    textLimit: 50,
  };

  const aiProviderMock: jest.Mocked<AiProvider> = {
    transcribeAudio: jest.fn(),
    interpretText: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      (callback: (tx: typeof prismaMock) => unknown) => callback(prismaMock),
    );
    quotaServiceMock.consumeAudioQuota.mockResolvedValue(undefined);
    quotaServiceMock.consumeTextQuota.mockResolvedValue(undefined);
    quotaServiceMock.getQuotaSummary.mockResolvedValue(defaultQuotaSummary);
    quotaServiceMock.getQuotaStatus.mockResolvedValue({
      audioUsed: 0,
      audioLimit: 15,
      audioRemaining: 15,
      textUsed: 1,
      textLimit: 50,
      textRemaining: 49,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssistantService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: PeriodsService, useValue: periodsServiceMock },
        { provide: AssistantQuotaService, useValue: quotaServiceMock },
        { provide: AI_PROVIDER, useValue: aiProviderMock },
      ],
    }).compile();

    service = module.get<AssistantService>(AssistantService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should reject audio file with invalid magic bytes before consuming quota or calling AI', async () => {
    const fakeTxt = Buffer.from('not-a-valid-audio-file-at-all');

    await expect(
      service.transcribe('u1', {
        buffer: fakeTxt,
        mimetype: 'audio/webm',
        originalname: 'bad.webm',
        size: fakeTxt.length,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(quotaServiceMock.consumeAudioQuota).not.toHaveBeenCalled();
    expect(aiProviderMock.transcribeAudio).not.toHaveBeenCalled();
  });

  it('should accept valid WebM magic bytes, consume audio quota, and return transcribed text', async () => {
    const validWebm = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
      Buffer.alloc(32, 0x01),
    ]);
    aiProviderMock.transcribeAudio.mockResolvedValue('Corte de 15 dólares');

    const result = await service.transcribe('u1', {
      buffer: validWebm,
      mimetype: 'audio/webm',
      originalname: 'voice.webm',
      size: validWebm.length,
    });

    expect(quotaServiceMock.consumeAudioQuota).toHaveBeenCalledWith('u1');
    expect(aiProviderMock.transcribeAudio).toHaveBeenCalledWith(
      validWebm,
      'audio/webm',
      'audio.webm',
    );
    expect(result).toEqual({
      text: 'Corte de 15 dólares',
      quota: defaultQuotaSummary,
    });
  });

  it('should create PENDING AssistantProposal on propose_movements without inserting CashMovement', async () => {
    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'propose_movements',
      message: 'Ya registré tu corte en caja.',
      movements: [
        {
          type: 'INCOME',
          amount: 15,
          description: 'Corte clásico',
          effectiveDate: null,
        },
      ],
    });
    const expiresAt = new Date(Date.now() + 600_000);
    prismaMock.assistantProposal.create.mockResolvedValue({
      id: 'prop-1',
      expiresAt,
    });

    const result = await service.interpret('u1', {
      text: 'Regístrame un corte de 15 dólares',
    });

    expect(result.operation).toBe('propose_movements');
    if (result.operation === 'propose_movements') {
      expect(result.proposalId).toBe('prop-1');
      expect(result.movements).toHaveLength(1);
      expect(result.movements[0].type).toBe(MovementType.INCOME);
      expect(result.message).toBe(
        'Propuesta lista (1 movimiento(s)). Revisa y confirma para guardarlos en caja.',
      );
    }
    expect(prismaMock.cashMovement.create).not.toHaveBeenCalled();
  });

  it('should return server-computed summary and deterministic formatted message when operation is summary', async () => {
    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'summary',
      message: 'Mensaje alucinado por el LLM.',
    });
    periodsServiceMock.getOrCreateOpenPeriod.mockResolvedValue({ id: 'p-open' });
    periodsServiceMock.findById.mockResolvedValue({
      id: 'p-open',
      totalIncome: 50,
      totalAdvance: 10,
      totalLocalExpense: 5,
      totalPocketLoan: 0,
      workerShare: 25,
      ownerShare: 25,
      netPayment: 15,
      cashInBox: 35,
      ownerTakesFromCash: 20,
    });

    const result = await service.interpret('u1', { text: '¿Cómo va la caja?' });

    expect(result.operation).toBe('summary');
    if (result.operation === 'summary') {
      expect(result.summary.totalIncome).toBe(50);
      expect(result.summary.netPayment).toBe(15);
      expect(result.message).toBe(
        'Resumen de caja actual: Ingresos $50.00, Gastos del local $5.00, Efectivo en caja $35.00, Pago neto $15.00.',
      );
    }
  });

  it('should preserve AI provider message when operation is question', async () => {
    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'question',
      message: '¿Qué monto cobraste por el corte?',
    });

    const result = await service.interpret('u1', { text: 'Hice un corte' });

    expect(result).toEqual({
      operation: 'question',
      message: '¿Qué monto cobraste por el corte?',
      quota: defaultQuotaSummary,
    });
  });

  it('should return question without creating proposal when LLM proposes a future date beyond tomorrow', async () => {
    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'propose_movements',
      message: 'Propuesta futura',
      movements: [
        {
          type: 'INCOME',
          amount: 20,
          description: 'Corte futuro',
          effectiveDate: '2099-01-01',
        },
      ],
    });

    const result = await service.interpret('u1', {
      text: 'Corte el 1 de enero de 2099 por 20 dólares',
    });

    expect(result.operation).toBe('question');
    expect(result.quota).toEqual(defaultQuotaSummary);
    expect(prismaMock.assistantProposal.create).not.toHaveBeenCalled();
  });

  it('should reject confirmProposal with 400 when edited movement date is beyond tomorrow', async () => {
    prismaMock.assistantProposal.findFirst.mockResolvedValue({
      id: 'prop-future',
      userId: 'u1',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 60_000),
      payload: { movements: [], message: '' },
    });

    await expect(
      service.confirmProposal('u1', 'prop-future', {
        movements: [
          {
            type: MovementType.INCOME,
            amount: 15,
            effectiveDate: '2099-05-01',
            description: 'Corte futuro',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should propagate 429 when quota is exceeded without calling AI provider', async () => {
    quotaServiceMock.consumeTextQuota.mockRejectedValue(
      new HttpException('Límite excedido', HttpStatus.TOO_MANY_REQUESTS),
    );

    await expect(
      service.interpret('u1', { text: 'Corte de 10' }),
    ).rejects.toThrow(HttpException);
    expect(aiProviderMock.interpretText).not.toHaveBeenCalled();
  });

  it('should throw 404 on confirmProposal if proposal does not belong to user (IDOR)', async () => {
    prismaMock.assistantProposal.findFirst.mockResolvedValue(null);

    await expect(service.confirmProposal('u2', 'prop-u1', {})).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should return idempotent movements when proposal is already DONE', async () => {
    prismaMock.assistantProposal.findFirst.mockResolvedValue({
      id: 'prop-done',
      userId: 'u1',
      status: 'DONE',
      resultMovementIds: ['m1'],
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.cashMovement.findMany.mockResolvedValue([
      {
        id: 'm1',
        userId: 'u1',
        periodId: 'p1',
        type: MovementType.INCOME,
        amount: new Prisma.Decimal('20.00'),
        effectiveDate: new Date('2026-12-19T05:00:00.000Z'),
        description: 'Corte',
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const result = await service.confirmProposal('u1', 'prop-done', {});

    expect(result.idempotent).toBe(true);
    expect(result.movements).toHaveLength(1);
    expect(prismaMock.cashMovement.create).not.toHaveBeenCalled();
  });

  it('should reject confirmProposal when proposal is CANCELLED or expired', async () => {
    prismaMock.assistantProposal.findFirst.mockResolvedValueOnce({
      id: 'prop-cancelled',
      userId: 'u1',
      status: 'CANCELLED',
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(
      service.confirmProposal('u1', 'prop-cancelled', {}),
    ).rejects.toThrow(BadRequestException);

    prismaMock.assistantProposal.findFirst.mockResolvedValueOnce({
      id: 'prop-expired',
      userId: 'u1',
      status: 'PENDING',
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(
      service.confirmProposal('u1', 'prop-expired', {}),
    ).rejects.toThrow(BadRequestException);
  });

  it('should cancel PENDING proposal and reject cancelling DONE proposal', async () => {
    prismaMock.assistantProposal.findFirst.mockResolvedValueOnce({
      id: 'prop-1',
      userId: 'u1',
      status: 'PENDING',
    });
    const res = await service.cancelProposal('u1', 'prop-1');
    expect(res).toEqual({ proposalId: 'prop-1', status: 'CANCELLED' });

    prismaMock.assistantProposal.findFirst.mockResolvedValueOnce({
      id: 'prop-done',
      userId: 'u1',
      status: 'DONE',
    });
    await expect(service.cancelProposal('u1', 'prop-done')).rejects.toThrow(
      BadRequestException,
    );
  });
});
