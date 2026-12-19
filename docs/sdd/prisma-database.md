# SDD — Capa de Datos (Prisma y PostgreSQL)

- **Ubicación**: `prisma/`, `prisma.config.ts`, `src/prisma/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-18`

---

## 1. Propósito y Responsabilidad
Provee acceso tipado y con pool de conexiones a PostgreSQL mediante Prisma 7 (`@prisma/adapter-pg` + `pg.Pool`), gestionando el ciclo de vida de conexión y las migraciones versionadas.

## 2. Estructura de Archivos
- `prisma/schema.prisma`: definición de modelos (`User`, `Period`, `CashMovement`), índices compuestos, columnas nullable de snapshot financiero en `Period` y enums (`AuthProvider`, `PeriodStatus`, `MovementType`).
- `prisma/migrations/20260214174731_init/migration.sql`: migración inicial.
- `prisma/migrations/20261218223000_add_indexes_and_period_snapshots/migration.sql`: migración aditiva Fase 2 (9 columnas nullable de snapshot en `Period`, 4 índices compuestos e índice único parcial `"Period_userId_open_key"`).
- `prisma/migrations/20261219001000_add_cash_movement_soft_delete/migration.sql`: migración aditiva Fase 4 (columna nullable `deletedAt` e índice compuesto `"CashMovement_periodId_deletedAt_idx"` en `CashMovement`, preservando intacto `"Period_userId_open_key"`).
- `prisma/migrations/20261219022500_add_assistant_proposals_and_quotas/migration.sql`: migración aditiva Fase 5 (`AssistantProposalStatus`, tablas `AssistantProposal` y `AssistantQuota` e índice `AssistantProposal_userId_status_expiresAt_idx`, sin alterar `"Period_userId_open_key"` ni tablas existentes).
- `prisma/scripts/01_check_duplicate_open_periods.sql`: consulta de solo lectura previa al despliegue para validar que no existan periodos `OPEN` duplicados por usuario.
- `prisma/scripts/02_backfill_closed_period_snapshots.sql`: script SQL idempotente para poblar los snapshots de periodos `CLOSED` existentes desde `CashMovement` activos (`deletedAt IS NULL`) sin modificar ni borrar movimientos.
- `prisma.config.ts`: configuración Prisma 7 que carga `DATABASE_URL` con `dotenv/config`.
- `src/prisma/prisma.module.ts`: módulo `@Global()` que exporta `PrismaService`.
- `src/prisma/prisma.service.ts`: extiende `PrismaClient`, crea `pg.Pool` + `PrismaPg`, implementa `OnModuleInit` (`$connect`) y `OnModuleDestroy` (`$disconnect` + `pool.end()` para cierre limpio sin *open handles*).

## 3. Reglas de Evolución de Base de Datos (Producción Activa)
La base de datos contiene datos históricos reales de clientes utilizados para consulta y análisis estadístico. Por lo tanto:
1. **Nunca** ejecutar `prisma migrate reset` ni migraciones que eliminen/trunquen tablas o columnas con datos históricos.
2. Toda evolución debe seguir el patrón **aditivo (Expand & Contract)**:
   - Agregar índices (`CREATE INDEX`).
   - Agregar columnas nuevas como `NULL` o con valor por defecto.
   - Ejecutar *backfill* verificado antes de endurecer restricciones.
3. Antes de aplicar cualquier migración en producción, tomar un respaldo previo (`pg_dump`), ejecutar `prisma/scripts/01_check_duplicate_open_periods.sql` y validar `prisma migrate status`.

## 4. Migración Fase 2 (Preparada localmente — Pendiente de ejecución controlada en producción)
1. **Índices compuestos**:
   - `Period(userId, status)` (`"Period_userId_status_idx"`)
   - `Period(userId, closedAt)` (`"Period_userId_closedAt_idx"`)
   - `CashMovement(periodId, effectiveDate)` (`"CashMovement_periodId_effectiveDate_idx"`)
   - `CashMovement(userId, effectiveDate)` (`"CashMovement_userId_effectiveDate_idx"`)
2. **Índice único parcial**:
   - `CREATE UNIQUE INDEX "Period_userId_open_key" ON "Period" ("userId") WHERE status = 'OPEN';`
3. **Columnas snapshot nullable `@db.Decimal(14, 2)` en `Period`** *(precisión ampliada para evitar overflow al acumular múltiples movimientos)*:
   - `totalIncome`, `totalAdvance`, `totalLocalExpense`, `totalPocketLoan`, `workerShare`, `ownerShare`, `netPayment`, `cashInBox`, `ownerTakesFromCash`.
   - En el backfill SQL (`02_backfill_closed_period_snapshots.sql`), el reparto 50/50 garantiza cuadre exacto de centavos impares con `workerShare = ROUND(totalIncome / 2.0, 2)` y `ownerShare = totalIncome - workerShare` (`workerShare + ownerShare = totalIncome`).
4. **Orden seguro de aplicación en producción**:
   1. Respaldo (`pg_dump`).
   2. Ejecutar `prisma/scripts/01_check_duplicate_open_periods.sql` (confirmar 0 filas).
   3. Aplicar migración (`npx prisma migrate deploy`).
   4. Ejecutar `prisma/scripts/02_backfill_closed_period_snapshots.sql`.

## 5. Historial de Cambios Relevantes
- `2026-02-14`: Migración inicial (`20260214174731_init`).
- `2026-12-18`: Documentación SDD de capa de datos, migración aditiva Fase 2 (`20261218223000_add_indexes_and_period_snapshots`) y scripts de verificación previa y backfill en `prisma/scripts/`.
- `2026-12-19`: Fase 4 — migración aditiva `20261219001000_add_cash_movement_soft_delete` (`CashMovement.deletedAt` + `CashMovement_periodId_deletedAt_idx`) y filtro `cm."deletedAt" IS NULL` en el backfill SQL.
- `2026-12-19`: Fase 5 — migración aditiva `20261219022500_add_assistant_proposals_and_quotas` (`AssistantProposal`, `AssistantQuota` y enum `AssistantProposalStatus`).
