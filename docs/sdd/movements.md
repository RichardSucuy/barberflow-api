# SDD — Módulo Movements

- **Ruta base**: `/movements`
- **Ubicación**: `src/movements/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-19`

---

## 1. Propósito y Responsabilidad
Gestiona el CRUD auditable de movimientos de caja (`INCOME`, `ADVANCE`, `LOCAL_EXPENSE`, `POCKET_LOAN`) asociados al usuario autenticado y a sus periodos de caja, con *soft delete* (`deletedAt`) y protección de inmutabilidad sobre periodos cerrados.

## 2. Estructura de Archivos
- `movements.module.ts`: registra `MovementsController` y `MovementsService`.
- `movements.controller.ts`: expone rutas protegidas por `JwtAuthGuard` y documentadas con `@nestjs/swagger`.
- `movements.service.ts`: lógica de creación (con apertura automática resiliente a `P2002`), edición (`PATCH`), eliminación lógica (`DELETE`), normalización de fechas en `BUSINESS_TIMEZONE` y consultas filtradas por `userId` y `deletedAt: null`.
- `dto/create-movement.dto.ts`: validación de `type`, `amount` (`>= 0.01`, `<= 100000`, max 2 decimales), `effectiveDate` (ISO 8601) y `description` (opcional).
- `dto/update-movement.dto.ts`: `PartialType(CreateMovementDto)` desde `@nestjs/swagger`, permitiendo editar únicamente `type`, `amount`, `effectiveDate` y `description`.

## 3. Contratos HTTP (Endpoints)

Todas las rutas requieren `Authorization: Bearer <token>`.

| Método | Ruta | DTO / Param | Respuesta | Errores |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/movements` | `CreateMovementDto` | Movimiento creado serializado (`amount: number`, `effectiveDate: string`) | `400`, `401` |
| `GET` | `/movements/current-period` | — | Lista de movimientos activos (`deletedAt: null`) del periodo `OPEN` actual (`effectiveDate desc`), o `[]` | `401` |
| `GET` | `/movements/period/:periodId` | Param `periodId` | Lista de movimientos activos del periodo (`effectiveDate asc`) solo si el periodo pertenece al usuario | `401`, `404` |
| `GET` | `/movements` | — | Lista de todos los movimientos activos del usuario (`effectiveDate desc`) | `401` |
| `PATCH` | `/movements/:id` | Param `id`, `UpdateMovementDto` | Movimiento actualizado serializado | `400` (body vacío, datos inválidos o periodo `CLOSED`), `401`, `404` |
| `DELETE` | `/movements/:id` | Param `id` | `{ id, deleted: true, deletedAt }` (borrado lógico auditable) | `400` (periodo `CLOSED`), `401`, `404` |

*(Nota de enrutamiento NestJS: `GET /movements/current-period` está declarado antes de rutas dinámicas para evitar colisiones.)*

## 4. Reglas de Negocio y Seguridad
- **Aislamiento por usuario (Ownership)**:
  - `findByPeriod`, `update` y `remove` validan pertenencia a `req.user.userId`; si el recurso no existe, pertenece a otro usuario o ya fue borrado lógicamente, responden `404 NotFoundException`.
- **Soft Delete auditable (`deletedAt`)**:
  - `DELETE /movements/:id` nunca borra físicamente la fila: persiste `deletedAt = new Date()`.
  - Todas las lecturas (`findByCurrentPeriod`, `findByUser`, `findByPeriod`, `update`, `remove`) filtran estrictamente `deletedAt: null`.
- **Inmutabilidad de periodos cerrados**:
  - `PATCH /movements/:id` y `DELETE /movements/:id` rechazan con `400 BadRequestException` cualquier movimiento cuyo periodo esté en estado `CLOSED`.
- **Body vacío en `PATCH`**: se rechaza con `400 BadRequestException` si no se envía al menos uno de los 4 campos editables.
- **Apertura automática de periodo (resiliente a concurrencia)**:
  - Si al registrar un movimiento el usuario no tiene un periodo `OPEN`, `create()` crea uno automáticamente y vincula el movimiento. Ante un conflicto concurrente Prisma `P2002` (`"Period_userId_open_key"`), captura el error y re-consulta el periodo `OPEN` existente sin devolver HTTP 500.
- **Límite de monto**: `amount` está acotado entre `0.01` y `100000` (`MAX_MOVEMENT_AMOUNT`) con máximo 2 decimales.
- **Normalización de fechas (`BUSINESS_TIMEZONE = 'America/Guayaquil'`)**:
  - `YYYY-MM-DD` se interpreta a las `00:00:00` en `America/Guayaquil` y se convierte a UTC con `fromZonedTime`.
  - Timestamps ISO 8601 completos se parsean directamente con `new Date(...)` validando que no sea `Invalid Date`.

## 5. Dependencias e Impacto en Base de Datos
- **Modelos Prisma**: `CashMovement` (incluyendo `deletedAt` e índice `CashMovement_periodId_deletedAt_idx`), `Period`.
- **Configuración**: `BUSINESS_TIMEZONE` (`src/config/timezone.config.ts`).
- **Módulos**: `PrismaModule`, `JwtAuthGuard`.

## 6. Riesgos Conocidos / Deuda Técnica
- `GET /movements` sin paginación puede crecer indefinidamente; conviene añadir paginación y filtros por rango de fechas cuando escale el volumen.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Corregido IDOR en `GET /movements/period/:periodId` y parseo de `effectiveDate`.
- `2026-12-18`: Fase 3 — añadido `@Max(100000)` en `CreateMovementDto.amount` y manejo de concurrencia `P2002`.
- `2026-12-19`: Fase 4 — añadidos `PATCH /movements/:id` (`UpdateMovementDto`), `DELETE /movements/:id` (soft delete `deletedAt`), filtro estricto `deletedAt: null` en todas las consultas y anotaciones Swagger/OpenAPI.
