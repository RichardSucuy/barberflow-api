# SDD — Módulo Periods

- **Ruta base**: `/periods`
- **Ubicación**: `src/periods/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-18`

---

## 1. Propósito y Responsabilidad
Administra el ciclo de vida de los periodos de caja de cada usuario: apertura automática de un periodo `OPEN`, cierre con liquidación financiera 50/50 (`CLOSED`), consulta de detalle de un periodo y listado paginado de periodos cerrados.

## 2. Estructura de Archivos
- `periods.module.ts`: registra `PeriodsController` y `PeriodsService`.
- `periods.controller.ts`: expone rutas protegidas por `JwtAuthGuard`.
- `periods.service.ts`: lógica de apertura, cierre, cálculo financiero con `Prisma.Decimal` y paginación.
- `dto/get-closed-periods-query.dto.ts`: validación de paginación (`page >= 1`, `limit` entre `1` y `100`).

## 3. Contratos HTTP (Endpoints)

Todas las rutas requieren `Authorization: Bearer <token>`.

| Método | Ruta | DTO / Query | Respuesta | Errores |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/periods/current` | — | Periodo `OPEN` actual (lo crea automáticamente si no existe) | `401` |
| `GET` | `/periods/closed` | `GetClosedPeriodsQueryDto` (`page=1`, `limit=10`, max `100`) | `{ data: ClosedPeriodSummary[], total: number, page: number, limit: number }` | `400`, `401` |
| `POST` | `/periods/:periodId/close` | Param `periodId` | Resumen financiero del cierre (`periodId`, `totalIncome`, `totalAdvance`, `totalLocalExpense`, `totalPocketLoan`, `workerShare`, `ownerShare`, `netPayment`, `cashInBox`, `ownerTakesFromCash`) | `400` (ya cerrado), `401`, `403`/`404` |
| `GET` | `/periods` | — | Lista de periodos del usuario ordenados por `createdAt desc` | `401` |
| `GET` | `/periods/:periodId` | Param `periodId` | Periodo del usuario con `cashMovements` serializados y totales calculados | `401`, `404` (no existe o no pertenece al usuario) |

## 4. Reglas de Negocio y Seguridad
- **Aislamiento por usuario (Ownership)**:
  - `findById(userId, periodId)` filtra por `{ id: periodId, userId }` y lanza `NotFoundException` si no existe o pertenece a otro usuario (mitiga IDOR).
  - `closePeriod(userId, periodId)` valida existencia, ownership (`ForbiddenException` si no pertenece al usuario) y estado (`BadRequestException` si ya está `CLOSED`).
- **Cálculo financiero unificado (`calculatePeriodSummaryDecimals` / `calculatePeriodSummary`)**:
  - Usa exclusivamente `Prisma.Decimal` con redondeo explícito a 2 decimales (`ROUND_HALF_UP`), idéntico al backfill SQL de Fase 2:
    - `workerShare = totalIncome.div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)`
    - `ownerShare = totalIncome.minus(workerShare)` *(garantiza `workerShare + ownerShare = totalIncome` incluso en centavos impares, ej. `15.01 → 7.51 / 7.50`)*
    - `netPayment = workerShare - totalAdvance + totalPocketLoan`
    - `cashInBox = totalIncome - totalAdvance - totalLocalExpense`
    - `ownerTakesFromCash = cashInBox - netPayment`
- **Escritura atómica de snapshots (`closePeriod`)**:
  - Se ejecuta dentro de `prisma.$transaction(...)` actualizando `status = 'CLOSED'`, `closedAt` y las 9 columnas snapshot `DECIMAL(14, 2)` mediante `updateMany` condicionado a `{ id: periodId, userId, status: 'OPEN' }` para evitar cierres duplicados concurrentes.
- **Lectura optimizada con snapshots (`findClosedByUser` y `findById`)**:
  - `findClosedByUser` lee directamente las 9 columnas snapshot de `Period` sin consultar `CashMovement`; solo si algún periodo histórico tiene `totalIncome === null` realiza una consulta en lote (*fallback* en vivo).
  - `findById` devuelve el resumen desde el snapshot si `status === 'CLOSED'` y tiene snapshot completo, manteniendo la lista serializada de `cashMovements` (`amount: number`, `effectiveDate: string`).
- **Exclusión estricta de movimientos borrados (`deletedAt: null`)**:
  - `closePeriod`, `findById`, el fallback de `findClosedByUser` y `calculatePeriodSummaryDecimals` excluyen estrictamente cualquier movimiento con `deletedAt !== null` para evitar fugas contables.
- **Resiliencia ante concurrencia (`P2002`)**:
  - `getOrCreateOpenPeriod` captura el error Prisma `P2002` del índice único parcial `"Period_userId_open_key"` y re-consulta el periodo `OPEN` existente en lugar de devolver HTTP 500.

## 5. Dependencias e Impacto en Base de Datos
- **Modelos Prisma**: `Period`, `CashMovement`.
- **Módulos**: `PrismaModule`, `JwtAuthGuard` (`src/auth/guard/jwt-auth.guard.ts`).

## 6. Riesgos Conocidos / Deuda Técnica
- **Despliegue coordinado**: aplicar las migraciones `20261218223000_add_indexes_and_period_snapshots` y `20261219001000_add_cash_movement_soft_delete` junto con el backfill `prisma/scripts/02_backfill_closed_period_snapshots.sql` en producción.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Corregido IDOR en `GET /periods/:periodId`, unificado cálculo con `Prisma.Decimal` en `findClosedByUser`, serialización de `cashMovements` en `findById`, validación de paginación con DTO y `ForbiddenException` en ownership de `closePeriod`.
- `2026-12-18`: Preparado esquema y migración aditiva Fase 2 con columnas nullable de snapshot financiero e índices en `Period`.
- `2026-12-18`: Fase 3 — redondeo exacto 50/50 (`ROUND_HALF_UP` + `ownerShare = totalIncome - workerShare`), persistencia atómica de snapshots en `closePeriod`, lectura directa de snapshots en `findClosedByUser`/`findById` con fallback, y resiliencia `P2002` en `getOrCreateOpenPeriod`.
- `2026-12-19`: Fase 4 — filtro estricto `deletedAt: null` en `closePeriod`, `findById`, fallback de `findClosedByUser` y `calculatePeriodSummaryDecimals`, más anotaciones Swagger/OpenAPI.
