# SDD — Capa de Datos (Prisma y PostgreSQL)

- **Ubicación**: `prisma/`, `prisma.config.ts`, `src/prisma/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-18`

---

## 1. Propósito y Responsabilidad
Provee acceso tipado y con pool de conexiones a PostgreSQL mediante Prisma 7 (`@prisma/adapter-pg` + `pg.Pool`), gestionando el ciclo de vida de conexión y las migraciones versionadas.

## 2. Estructura de Archivos
- `prisma/schema.prisma`: definición de modelos (`User`, `Period`, `CashMovement`) y enums (`AuthProvider`, `PeriodStatus`, `MovementType`).
- `prisma/migrations/20260214174731_init/migration.sql`: migración inicial.
- `prisma.config.ts`: configuración Prisma 7 que carga `DATABASE_URL` con `dotenv/config`.
- `src/prisma/prisma.module.ts`: módulo `@Global()` que exporta `PrismaService`.
- `src/prisma/prisma.service.ts`: extiende `PrismaClient`, crea `pg.Pool` + `PrismaPg`, implementa `OnModuleInit` (`$connect`) y `OnModuleDestroy` (`$disconnect`).

## 3. Reglas de Evolución de Base de Datos (Producción Activa)
La base de datos contiene datos históricos reales de clientes utilizados para consulta y análisis estadístico. Por lo tanto:
1. **Nunca** ejecutar `prisma migrate reset` ni migraciones que eliminen/trunquen tablas o columnas con datos históricos.
2. Toda evolución debe seguir el patrón **aditivo (Expand & Contract)**:
   - Agregar índices (`CREATE INDEX`).
   - Agregar columnas nuevas como `NULL` o con valor por defecto.
   - Ejecutar *backfill* verificado antes de endurecer restricciones.
3. Antes de aplicar cualquier migración en producción, tomar un respaldo previo (`pg_dump`) y validar `prisma migrate status`.

## 4. Plan de Mejora de Esquema (Fase 2 — Pendiente de Aprobación)
Cambios 100% no destructivos recomendados para escalar analítica y consistencia sin perder ningún dato existente:
1. **Índices de rendimiento y analítica**:
   - `@@index([userId, status])` y `@@index([userId, closedAt])` en `Period`.
   - `@@index([periodId, effectiveDate])` y `@@index([userId, effectiveDate])` en `CashMovement`.
2. **Integridad de periodo único abierto**:
   - Índice único parcial SQL: `CREATE UNIQUE INDEX "Period_one_open_per_user_idx" ON "Period" ("userId") WHERE status = 'OPEN';` (previa verificación de que ningún usuario tenga >1 periodo `OPEN`).
3. **Snapshots opcionales de cierre en `Period` (para reportes rápidos)**:
   - Columnas `Decimal(10, 2)` nullable (`totalIncome`, `totalAdvance`, `totalLocalExpense`, `totalPocketLoan`, `workerShare`, `ownerShare`, `netPayment`, `cashInBox`, `ownerTakesFromCash`) + script SQL de *backfill* calculado desde `CashMovement` para periodos ya cerrados, manteniendo intactos todos los `CashMovement` históricos.

## 5. Historial de Cambios Relevantes
- `2026-02-14`: Migración inicial (`20260214174731_init`).
- `2026-12-18`: Documentación SDD de capa de datos y política de migraciones no destructivas.
