import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AiProvider } from '../src/assistant/interfaces/ai-provider.interface';
import { PrismaService } from '../src/prisma/prisma.service';
import { cleanDatabase, createE2eApp } from './helpers/e2e-app.helper';

describe('BarberFlow API — Real PostgreSQL E2E', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let aiProviderMock: jest.Mocked<AiProvider>;

  beforeAll(async () => {
    const setup = await createE2eApp();
    app = setup.app;
    prisma = setup.prisma;
    aiProviderMock = setup.aiProviderMock;
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await cleanDatabase(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await cleanDatabase(prisma);
    }
    if (app) {
      await app.close();
    }
  });

  async function registerAndLogin(params: {
    name: string;
    email: string;
    password: string;
  }) {
    const registerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send(params)
      .expect(201);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: params.email, password: params.password })
      .expect(201);

    return {
      user: registerRes.body as { id: string; email: string; name: string },
      accessToken: loginRes.body.accessToken as string,
    };
  }

  it('1. Auth real: registers LOCAL user, obtains real JWT, and accesses protected routes', async () => {
    const { user, accessToken } = await registerAndLogin({
      name: 'Barbero Uno',
      email: 'barbero1@barberflow.test',
      password: 'Password123!',
    });

    expect(user.id).toBeDefined();
    expect(accessToken).toBeTruthy();

    // Sin token debe fallar con 401
    await request(app.getHttpServer()).get('/auth/me').expect(401);

    // Con JWT real debe devolver el perfil autenticado
    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(meRes.body).toEqual({
      userId: user.id,
      email: 'barbero1@barberflow.test',
      name: 'Barbero Uno',
    });
  });

  it('2. Input hardening: rejects POST /movements with amount 100001 (@Max(100000)) with 400 Bad Request', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Max',
      email: 'max@barberflow.test',
      password: 'Password123!',
    });

    const res = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 100001,
        effectiveDate: '2026-12-18',
        description: 'Monto absurdo de prueba',
      })
      .expect(400);

    expect(res.body.statusCode).toBe(400);

    const count = await prisma.cashMovement.count();
    expect(count).toBe(0);
  });

  it('3. Real P2002 concurrency: two parallel POST /movements without open period both succeed and share a single OPEN period', async () => {
    const { user, accessToken } = await registerAndLogin({
      name: 'Barbero Concurrente',
      email: 'concurrent@barberflow.test',
      password: 'Password123!',
    });

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/movements')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          type: 'INCOME',
          amount: 12.5,
          effectiveDate: '2026-12-18',
          description: 'Corte paralelo 1',
        }),
      request(app.getHttpServer())
        .post('/movements')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          type: 'INCOME',
          amount: 17.5,
          effectiveDate: '2026-12-18',
          description: 'Corte paralelo 2',
        }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const openPeriods = await prisma.period.findMany({
      where: { userId: user.id, status: 'OPEN' },
    });
    expect(openPeriods).toHaveLength(1);

    const movements = await prisma.cashMovement.findMany({
      where: { userId: user.id },
    });
    expect(movements).toHaveLength(2);
    expect(movements.every((m) => m.periodId === openPeriods[0].id)).toBe(true);
    expect(res1.body.periodId).toBe(openPeriods[0].id);
    expect(res2.body.periodId).toBe(openPeriods[0].id);
  });

  it('4. Odd-cent closing + real JSON serialization: persists 9 non-null snapshot columns and returns numeric totals', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Centavos',
      email: 'cents@barberflow.test',
      password: 'Password123!',
    });

    const movRes = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 15.01,
        effectiveDate: '2026-12-18',
        description: 'Corte con centavos impares',
      })
      .expect(201);

    const periodId = movRes.body.periodId as string;
    expect(periodId).toBeTruthy();

    const closeRes = await request(app.getHttpServer())
      .post(`/periods/${periodId}/close`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    expect(closeRes.body.workerShare).toBe(7.51);
    expect(closeRes.body.ownerShare).toBe(7.5);

    // (a) Verificar en PostgreSQL que las 9 columnas snapshot quedaron persistidas (no NULL)
    const dbPeriod = await prisma.period.findUnique({
      where: { id: periodId },
    });

    expect(dbPeriod).not.toBeNull();
    expect(dbPeriod?.status).toBe('CLOSED');
    expect(dbPeriod?.closedAt).toBeInstanceOf(Date);
    expect(dbPeriod?.totalIncome).not.toBeNull();
    expect(dbPeriod?.totalAdvance).not.toBeNull();
    expect(dbPeriod?.totalLocalExpense).not.toBeNull();
    expect(dbPeriod?.totalPocketLoan).not.toBeNull();
    expect(dbPeriod?.workerShare).not.toBeNull();
    expect(dbPeriod?.ownerShare).not.toBeNull();
    expect(dbPeriod?.netPayment).not.toBeNull();
    expect(dbPeriod?.cashInBox).not.toBeNull();
    expect(dbPeriod?.ownerTakesFromCash).not.toBeNull();

    expect(dbPeriod?.totalIncome?.toNumber()).toBe(15.01);
    expect(dbPeriod?.workerShare?.toNumber()).toBe(7.51);
    expect(dbPeriod?.ownerShare?.toNumber()).toBe(7.5);

    // (b) Verificar GET /periods/closed?page=1&limit=5 con tipos JS number (no strings)
    const closedRes = await request(app.getHttpServer())
      .get('/periods/closed?page=1&limit=5')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(closedRes.body.total).toBe(1);
    expect(closedRes.body.data).toHaveLength(1);

    const item = closedRes.body.data[0];
    expect(item.id).toBe(periodId);
    expect(item.workerShare).toBe(7.51);
    expect(item.ownerShare).toBe(7.5);
    expect(item.totalIncome).toBe(15.01);

    const numericFields = [
      'totalIncome',
      'totalAdvance',
      'totalLocalExpense',
      'totalPocketLoan',
      'workerShare',
      'ownerShare',
      'netPayment',
      'cashInBox',
      'ownerTakesFromCash',
    ];
    for (const field of numericFields) {
      expect(typeof item[field]).toBe('number');
    }
  });

  it('5. Real IDOR protection: second user receives 403/404 and zero data leakage on first user period and movements', async () => {
    const userA = await registerAndLogin({
      name: 'Usuario A',
      email: 'usera@barberflow.test',
      password: 'Password123!',
    });

    const userB = await registerAndLogin({
      name: 'Usuario B',
      email: 'userb@barberflow.test',
      password: 'Password123!',
    });

    const movRes = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        type: 'INCOME',
        amount: 25,
        effectiveDate: '2026-12-18',
        description: 'Ingreso privado de Usuario A',
      })
      .expect(201);

    const periodIdA = movRes.body.periodId as string;

    const periodRes = await request(app.getHttpServer())
      .get(`/periods/${periodIdA}`)
      .set('Authorization', `Bearer ${userB.accessToken}`);

    expect([403, 404]).toContain(periodRes.status);
    expect(periodRes.body.cashMovements).toBeUndefined();
    expect(periodRes.body.totalIncome).toBeUndefined();

    const movementsRes = await request(app.getHttpServer())
      .get(`/movements/period/${periodIdA}`)
      .set('Authorization', `Bearer ${userB.accessToken}`);

    expect([403, 404]).toContain(movementsRes.status);
    expect(Array.isArray(movementsRes.body)).toBe(false);
  });

  it('6. PATCH /movements/:id in OPEN period updates amount and closed snapshot reflects the new value', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Edit',
      email: 'edit@barberflow.test',
      password: 'Password123!',
    });

    const createRes = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 10,
        effectiveDate: '2026-12-18',
        description: 'Corte inicial',
      })
      .expect(201);

    const movementId = createRes.body.id as string;
    const periodId = createRes.body.periodId as string;

    // Body vacío debe ser rechazado con 400
    await request(app.getHttpServer())
      .patch(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({})
      .expect(400);

    // Editar monto y descripción
    const patchRes = await request(app.getHttpServer())
      .patch(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        amount: 25.01,
        description: 'Corte corregido',
      })
      .expect(200);

    expect(patchRes.body.amount).toBe(25.01);
    expect(patchRes.body.description).toBe('Corte corregido');

    // Cerrar periodo y comprobar snapshot reflejando 25.01 -> 12.51 / 12.50
    const closeRes = await request(app.getHttpServer())
      .post(`/periods/${periodId}/close`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    expect(closeRes.body.totalIncome).toBe(25.01);
    expect(closeRes.body.workerShare).toBe(12.51);
    expect(closeRes.body.ownerShare).toBe(12.5);

    const dbPeriod = await prisma.period.findUnique({ where: { id: periodId } });
    expect(dbPeriod?.totalIncome?.toNumber()).toBe(25.01);
    expect(dbPeriod?.workerShare?.toNumber()).toBe(12.51);
    expect(dbPeriod?.ownerShare?.toNumber()).toBe(12.5);
  });

  it('7. DELETE /movements/:id soft-deletes in PostgreSQL, hides from GETs, and excludes from closed snapshot', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Delete',
      email: 'delete@barberflow.test',
      password: 'Password123!',
    });

    const movKeep = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 20,
        effectiveDate: '2026-12-18',
        description: 'Corte válido',
      })
      .expect(201);

    const movDelete = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 99,
        effectiveDate: '2026-12-18',
        description: 'Corte duplicado a borrar',
      })
      .expect(201);

    const periodId = movKeep.body.periodId as string;
    const deletedId = movDelete.body.id as string;

    const deleteRes = await request(app.getHttpServer())
      .delete(`/movements/${deletedId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(deleteRes.body.deleted).toBe(true);
    expect(deleteRes.body.deletedAt).toBeTruthy();

    // La fila sigue existiendo en PostgreSQL con deletedAt != null (auditoría)
    const dbDeleted = await prisma.cashMovement.findUnique({
      where: { id: deletedId },
    });
    expect(dbDeleted).not.toBeNull();
    expect(dbDeleted?.deletedAt).toBeInstanceOf(Date);

    // Desaparece de GET /movements/period/:id y GET /periods/:id
    const periodMovsRes = await request(app.getHttpServer())
      .get(`/movements/period/${periodId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(periodMovsRes.body).toHaveLength(1);
    expect(periodMovsRes.body[0].id).toBe(movKeep.body.id);

    const periodDetailRes = await request(app.getHttpServer())
      .get(`/periods/${periodId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(periodDetailRes.body.cashMovements).toHaveLength(1);
    expect(periodDetailRes.body.totalIncome).toBe(20);

    // Al cerrar periodo, el movimiento borrado NO se suma en el snapshot
    const closeRes = await request(app.getHttpServer())
      .post(`/periods/${periodId}/close`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);
    expect(closeRes.body.totalIncome).toBe(20);
    expect(closeRes.body.workerShare).toBe(10);
    expect(closeRes.body.ownerShare).toBe(10);
  });

  it('8. PATCH and DELETE on a movement in a CLOSED period return 400 Bad Request without altering DB or snapshot', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Closed',
      email: 'closed@barberflow.test',
      password: 'Password123!',
    });

    const movRes = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 40,
        effectiveDate: '2026-12-18',
        description: 'Corte cerrado',
      })
      .expect(201);

    const movementId = movRes.body.id as string;
    const periodId = movRes.body.periodId as string;

    await request(app.getHttpServer())
      .post(`/periods/${periodId}/close`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ amount: 999 })
      .expect(400);

    await request(app.getHttpServer())
      .delete(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(400);

    // Verificar inmutabilidad en BD
    const dbMov = await prisma.cashMovement.findUnique({ where: { id: movementId } });
    expect(dbMov?.amount.toNumber()).toBe(40);
    expect(dbMov?.deletedAt).toBeNull();

    const dbPeriod = await prisma.period.findUnique({ where: { id: periodId } });
    expect(dbPeriod?.totalIncome?.toNumber()).toBe(40);
  });

  it('9. PATCH and DELETE from another user (IDOR) or on an already soft-deleted movement return 404 Not Found', async () => {
    const userA = await registerAndLogin({
      name: 'Owner A',
      email: 'ownera@barberflow.test',
      password: 'Password123!',
    });

    const userB = await registerAndLogin({
      name: 'Intruder B',
      email: 'intruderb@barberflow.test',
      password: 'Password123!',
    });

    const movRes = await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        type: 'INCOME',
        amount: 30,
        effectiveDate: '2026-12-18',
        description: 'Movimiento privado',
      })
      .expect(201);

    const movementId = movRes.body.id as string;

    // IDOR desde Usuario B -> 404
    await request(app.getHttpServer())
      .patch(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ amount: 1 })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);

    // Usuario A borra el movimiento
    await request(app.getHttpServer())
      .delete(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    // PATCH y DELETE sobre un movimiento ya borrado -> 404
    await request(app.getHttpServer())
      .patch(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ amount: 50 })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/movements/${movementId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(404);
  });

  it('10. POST /auth/google with an invalid idToken responds 401 Unauthorized (never 500)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/google')
      .send({ idToken: 'not-a-valid-google-id-token' })
      .expect(401);

    expect(res.body.statusCode).toBe(401);
  });

  it('11. CORS preflight OPTIONS /movements/123 includes PATCH in access-control-allow-methods', async () => {
    const allowedOrigin = (process.env.FRONTEND_URL || 'http://localhost:3000')
      .split(',')[0]
      .trim();

    const res = await request(app.getHttpServer())
      .options('/movements/123')
      .set('Origin', allowedOrigin)
      .set('Access-Control-Request-Method', 'PATCH')
      .expect(204);

    const allowMethods = res.headers['access-control-allow-methods'] ?? '';
    expect(allowMethods.toUpperCase()).toContain('PATCH');
  });

  it('12. POST /assistant/transcribe rejects invalid magic bytes (400) and accepts valid WebM returning { text }', async () => {
    const { accessToken } = await registerAndLogin({
      name: 'Barbero Voz',
      email: 'voice@barberflow.test',
      password: 'Password123!',
    });

    const invalidAudio = Buffer.from('plain-text-masquerading-as-webm-audio');
    await request(app.getHttpServer())
      .post('/assistant/transcribe')
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('file', invalidAudio, {
        filename: 'fake.webm',
        contentType: 'audio/webm',
      })
      .expect(400);

    expect(aiProviderMock.transcribeAudio).not.toHaveBeenCalled();

    const validWebm = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
      Buffer.alloc(48, 0x02),
    ]);
    aiProviderMock.transcribeAudio.mockResolvedValueOnce(
      'Registra un corte de 18 dólares',
    );

    const res = await request(app.getHttpServer())
      .post('/assistant/transcribe')
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('file', validWebm, {
        filename: 'nota.webm',
        contentType: 'audio/webm',
      })
      .expect(201);

    expect(res.body.text).toBe('Registra un corte de 18 dólares');
    expect(res.body.quota).toEqual({
      audioRemaining: 14,
      audioLimit: 15,
      textRemaining: 50,
      textLimit: 50,
    });
    expect(aiProviderMock.transcribeAudio).toHaveBeenCalledTimes(1);
  });

  it('13. POST /assistant/interpret creates PENDING proposal without touching CashMovement, and summary returns real OPEN period totals', async () => {
    const { user, accessToken } = await registerAndLogin({
      name: 'Barbero Interpret',
      email: 'interpret@barberflow.test',
      password: 'Password123!',
    });

    // Registrar un movimiento real para probar summary luego
    await request(app.getHttpServer())
      .post('/movements')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        type: 'INCOME',
        amount: 30,
        effectiveDate: '2026-12-19',
        description: 'Corte base',
      })
      .expect(201);

    // (a) propose_movements -> persiste AssistantProposal PENDING y NO inserta CashMovement
    aiProviderMock.interpretText.mockResolvedValueOnce({
      operation: 'propose_movements',
      message: 'Propongo registrar estos 2 movimientos.',
      movements: [
        {
          type: 'INCOME',
          amount: 15,
          description: 'Corte degradado',
          effectiveDate: null,
        },
        {
          type: 'EXPENSE',
          amount: 4,
          description: 'Cuchillas',
          effectiveDate: null,
        },
      ],
    });

    const proposeRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'Un corte de 15 y 4 en cuchillas' })
      .expect(201);

    expect(proposeRes.body.operation).toBe('propose_movements');
    expect(proposeRes.body.proposalId).toBeTruthy();
    expect(proposeRes.body.movements).toHaveLength(2);
    expect(proposeRes.body.message).toBe(
      'Propuesta lista (2 movimiento(s)). Revisa y confirma para guardarlos en caja.',
    );

    const dbProposal = await prisma.assistantProposal.findUnique({
      where: { id: proposeRes.body.proposalId },
    });
    expect(dbProposal?.status).toBe('PENDING');
    expect(dbProposal?.userId).toBe(user.id);

    // CashMovement sigue teniendo únicamente el movimiento inicial (no los 2 propuestos)
    const countMovs = await prisma.cashMovement.count({
      where: { userId: user.id },
    });
    expect(countMovs).toBe(1);

    // (b) summary -> devuelve totales reales calculados en servidor del periodo OPEN
    aiProviderMock.interpretText.mockResolvedValueOnce({
      operation: 'summary',
      message: 'Este es el resumen actual de tu caja.',
    });

    const summaryRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: '¿Cómo va la caja?' })
      .expect(201);

    expect(summaryRes.body.operation).toBe('summary');
    expect(summaryRes.body.summary.totalIncome).toBe(30);
    expect(summaryRes.body.summary.workerShare).toBe(15);
    expect(summaryRes.body.summary.ownerShare).toBe(15);
    expect(summaryRes.body.message).toBe(
      'Resumen de caja actual: Ingresos $30.00, Gastos del local $0.00, Efectivo en caja $30.00, Pago neto $15.00.',
    );
  });

  it('14. POST /assistant/proposals/:id/confirm inserts user-edited movements and is idempotent on repeat calls', async () => {
    const { user, accessToken } = await registerAndLogin({
      name: 'Barbero Confirm',
      email: 'confirm@barberflow.test',
      password: 'Password123!',
    });

    aiProviderMock.interpretText.mockResolvedValueOnce({
      operation: 'propose_movements',
      message: 'Confirma el corte.',
      movements: [
        {
          type: 'INCOME',
          amount: 10,
          description: 'Corte sugerido',
          effectiveDate: '2026-12-19',
        },
      ],
    });

    const proposeRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'Corte de 10' })
      .expect(201);

    const proposalId = proposeRes.body.proposalId as string;

    // Primera confirmación con monto editado por el usuario (de 10 a 22.5)
    const confirm1 = await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/confirm`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        movements: [
          {
            type: 'INCOME',
            amount: 22.5,
            effectiveDate: '2026-12-19',
            description: 'Corte + barba editado',
          },
        ],
      })
      .expect(201);

    expect(confirm1.body.status).toBe('DONE');
    expect(confirm1.body.idempotent).toBe(false);
    expect(confirm1.body.movements).toHaveLength(1);
    expect(confirm1.body.movements[0].amount).toBe(22.5);

    // Segunda llamada idéntica -> idempotente, NO duplica filas en CashMovement
    const confirm2 = await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/confirm`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({})
      .expect(201);

    expect(confirm2.body.status).toBe('DONE');
    expect(confirm2.body.idempotent).toBe(true);
    expect(confirm2.body.movements).toHaveLength(1);
    expect(confirm2.body.movements[0].id).toBe(confirm1.body.movements[0].id);

    const totalRows = await prisma.cashMovement.count({
      where: { userId: user.id },
    });
    expect(totalRows).toBe(1);
  });

  it('15. Assistant IDOR (404), cancelled/expired proposals (400), and real PostgreSQL quota limit (429)', async () => {
    const userA = await registerAndLogin({
      name: 'Assistant Owner A',
      email: 'assist-a@barberflow.test',
      password: 'Password123!',
    });
    const userB = await registerAndLogin({
      name: 'Assistant Intruder B',
      email: 'assist-b@barberflow.test',
      password: 'Password123!',
    });

    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'propose_movements',
      message: 'Propuesta de prueba.',
      movements: [
        {
          type: 'INCOME',
          amount: 12,
          description: 'Corte',
          effectiveDate: '2026-12-19',
        },
      ],
    });

    const propRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ text: 'Corte de 12' })
      .expect(201);
    const proposalId = propRes.body.proposalId as string;

    // IDOR: Usuario B no puede confirmar ni cancelar propuesta de Usuario A (404)
    await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/confirm`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({})
      .expect(404);

    await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/cancel`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(404);

    // Cancelar propuesta y verificar que confirmar una cancelada devuelve 400
    await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/cancel`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .post(`/assistant/proposals/${proposalId}/confirm`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({})
      .expect(400);

    // Propuesta expirada en BD -> confirmar devuelve 400
    const expiredProposal = await prisma.assistantProposal.create({
      data: {
        userId: userA.user.id,
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 60_000),
        payload: {
          message: 'Expirada',
          movements: [
            {
              type: 'INCOME',
              amount: 10,
              description: 'Viejo',
              effectiveDate: '2026-12-19',
            },
          ],
        },
      },
    });

    await request(app.getHttpServer())
      .post(`/assistant/proposals/${expiredProposal.id}/confirm`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({})
      .expect(400);

    // Cuota por minuto (máx 10 req/min en PostgreSQL): Usuario B hace 10 interpretaciones y la 11ª recibe 429
    aiProviderMock.interpretText.mockResolvedValue({
      operation: 'question',
      message: '¿Cuál fue el monto?',
    });

    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post('/assistant/interpret')
        .set('Authorization', `Bearer ${userB.accessToken}`)
        .send({ text: `Consulta ${i + 1}` })
        .expect(201);
    }

    const quotaRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ text: 'Consulta 11 que excede el límite por minuto' })
      .expect(429);

    expect(quotaRes.body.message).toBe(
      'Demasiadas consultas seguidas. Espera un minuto e intenta de nuevo.',
    );

    // Simular ventana vencida en PostgreSQL (expiresAt < NOW()) y verificar reset atómico a count = 1
    await prisma.assistantQuota.update({
      where: { key: `minute:${userB.user.id}` },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ text: 'Consulta tras expirar ventana de minuto' })
      .expect(201);

    const resetQuota = await prisma.assistantQuota.findUnique({
      where: { key: `minute:${userB.user.id}` },
    });
    expect(resetQuota?.count).toBe(1);
  });

  it('16. GET /assistant/quota reports usage without consuming quota, /interpret includes quota, and future dates (> tomorrow) are rejected', async () => {
    const { user, accessToken } = await registerAndLogin({
      name: 'Barbero Quota & Fechas',
      email: 'quota-dates@barberflow.test',
      password: 'Password123!',
    });

    // GET /assistant/quota inicial sin consumir cuota
    const q1 = await request(app.getHttpServer())
      .get('/assistant/quota')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(q1.body).toEqual({
      audioUsed: 0,
      audioLimit: 15,
      audioRemaining: 15,
      textUsed: 0,
      textLimit: 50,
      textRemaining: 50,
    });

    // POST /assistant/interpret con fecha futura (> mañana) -> devuelve question SIN crear AssistantProposal + incluye quota
    aiProviderMock.interpretText.mockResolvedValueOnce({
      operation: 'propose_movements',
      message: 'Propuesta futura',
      movements: [
        {
          type: 'INCOME',
          amount: 25,
          description: 'Corte futuro',
          effectiveDate: '2099-12-31',
        },
      ],
    });

    const futureInterpretRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'Corte el 31 de diciembre de 2099 por 25 dólares' })
      .expect(201);

    expect(futureInterpretRes.body.operation).toBe('question');
    expect(futureInterpretRes.body.quota).toEqual({
      audioRemaining: 15,
      audioLimit: 15,
      textRemaining: 49,
      textLimit: 50,
    });

    const proposalsCount = await prisma.assistantProposal.count({
      where: { userId: user.id },
    });
    expect(proposalsCount).toBe(0);

    // Crear propuesta válida y confirmar con fecha futura editada -> 400 Bad Request
    aiProviderMock.interpretText.mockResolvedValueOnce({
      operation: 'propose_movements',
      message: 'Propuesta válida',
      movements: [
        {
          type: 'INCOME',
          amount: 15,
          description: 'Corte hoy',
          effectiveDate: null,
        },
      ],
    });

    const validPropRes = await request(app.getHttpServer())
      .post('/assistant/interpret')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'Hice $15 en un corte' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/assistant/proposals/${validPropRes.body.proposalId}/confirm`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        movements: [
          {
            type: 'INCOME',
            amount: 15,
            effectiveDate: '2099-01-15',
            description: 'Editado a fecha futura',
          },
        ],
      })
      .expect(400);

    // Verificar GET /assistant/quota refleja exactamente 2 usos de texto y no consume cuota adicional
    const q2 = await request(app.getHttpServer())
      .get('/assistant/quota')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(q2.body).toEqual({
      audioUsed: 0,
      audioLimit: 15,
      audioRemaining: 15,
      textUsed: 2,
      textLimit: 50,
      textRemaining: 48,
    });
  });
});
