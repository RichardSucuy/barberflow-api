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
- **Cálculo financiero unificado (`calculatePeriodSummary`)**:
  - Usa exclusivamente `Prisma.Decimal` tanto en `closePeriod`, `findById` como en `findClosedByUser`.
  - Fórmulas:
    - `workerShare = totalIncome / 2`
    - `ownerShare = totalIncome / 2`
    - `netPayment = workerShare - totalAdvance + totalPocketLoan`
    - `cashInBox = totalIncome - totalAdvance - totalLocalExpense`
    - `ownerTakesFromCash = cashInBox - netPayment`
- **Serialización consistente**: en `findById`, cada movimiento en `cashMovements` serializa `amount` a `number` y `effectiveDate` a ISO string.

## 5. Dependencias e Impacto en Base de Datos
- **Modelos Prisma**: `Period`, `CashMovement`.
- **Módulos**: `PrismaModule`, `JwtAuthGuard` (`src/auth/guard/jwt-auth.guard.ts`).

## 6. Riesgos Conocidos / Deuda Técnica
- **BD (Fase 2 preparada localmente, pendiente de despliegue en producción)**:
  - Migración aditiva `20261218223000_add_indexes_and_period_snapshots` lista con índices compuestos, índice único parcial `"Period_userId_open_key"` y 9 columnas nullable de snapshot financiero en `Period`.
  - Pendiente para fase siguiente en código (`src/periods/periods.service.ts`): persistir los snapshots al ejecutar `closePeriod()` y leerlos en `findClosedByUser()` (con fallback al cálculo dinámico si alguna fila aún estuviera en `NULL`).
  - **Nota de redondeo**: en `prisma/scripts/02_backfill_closed_period_snapshots.sql` ya se fijó la regla exacta de centavos impares (`workerShare = ROUND(totalIncome / 2.0, 2)` y `ownerShare = totalIncome - workerShare`, garantizando `workerShare + ownerShare = totalIncome`) sobre columnas `DECIMAL(14, 2)`. Al activar la persistencia de snapshots en `PeriodsService` (Fase 3), replicar esta misma regla en `calculatePeriodSummary`.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Corregido IDOR en `GET /periods/:periodId`, unificado cálculo con `Prisma.Decimal` en `findClosedByUser`, serialización de `cashMovements` en `findById`, validación de paginación con DTO y `ForbiddenException` en ownership de `closePeriod`.
- `2026-12-18`: Preparado esquema y migración aditiva Fase 2 con columnas nullable de snapshot financiero e índices en `Period` (sin alterar aún la lógica de `PeriodsService`).
