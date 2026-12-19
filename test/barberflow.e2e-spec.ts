import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { cleanDatabase, createE2eApp } from './helpers/e2e-app.helper';

describe('BarberFlow API — Real PostgreSQL E2E', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const setup = await createE2eApp();
    app = setup.app;
    prisma = setup.prisma;
  });

  beforeEach(async () => {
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
});
