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
- **BD (Fase 2 — no destructivo)**:
  - Falta índice único parcial en PostgreSQL (`UNIQUE ("userId") WHERE status = 'OPEN'`) para evitar condiciones de carrera ante dos requests concurrentes al crear periodo abierto.
  - Falta índice compuesto en `Period(userId, status)` y `Period(userId, closedAt)`.
  - Evaluar columnas opcionales de *snapshot* financiero en `Period` (con backfill desde `CashMovement`) para acelerar analítica y preservar liquidaciones históricas si en el futuro cambia la regla 50/50.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Corregido IDOR en `GET /periods/:periodId`, unificado cálculo con `Prisma.Decimal` en `findClosedByUser`, serialización de `cashMovements` en `findById`, validación de paginación con DTO y `ForbiddenException` en ownership de `closePeriod`.
