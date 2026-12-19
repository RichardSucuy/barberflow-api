# SDD — Módulo Movements

- **Ruta base**: `/movements`
- **Ubicación**: `src/movements/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-18`

---

## 1. Propósito y Responsabilidad
Gestiona el registro y consulta de movimientos de caja (`INCOME`, `ADVANCE`, `LOCAL_EXPENSE`, `POCKET_LOAN`) asociados al usuario autenticado y a sus periodos de caja.

## 2. Estructura de Archivos
- `movements.module.ts`: registra `MovementsController` y `MovementsService`.
- `movements.controller.ts`: expone rutas protegidas por `JwtAuthGuard`.
- `movements.service.ts`: lógica de creación (con apertura automática de periodo si no existe), normalización de fechas en `BUSINESS_TIMEZONE` y consultas filtradas por usuario.
- `dto/create-movement.dto.ts`: validación de `type`, `amount` (`>= 0.01`, `<= 100000`, max 2 decimales), `effectiveDate` (ISO 8601) y `description` (opcional).

## 3. Contratos HTTP (Endpoints)

Todas las rutas requieren `Authorization: Bearer <token>`.

| Método | Ruta | DTO / Param | Respuesta | Errores |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/movements` | `CreateMovementDto` | Movimiento creado serializado (`amount: number`, `effectiveDate: string`) | `400`, `401` |
| `GET` | `/movements/current-period` | — | Lista de movimientos del periodo `OPEN` actual (`effectiveDate desc`), o `[]` si no hay periodo abierto | `401` |
| `GET` | `/movements/period/:periodId` | Param `periodId` | Lista de movimientos del periodo (`effectiveDate asc`) solo si el periodo pertenece al usuario | `401`, `404` |
| `GET` | `/movements` | — | Lista de todos los movimientos del usuario (`effectiveDate desc`) | `401` |

*(Nota de enrutamiento NestJS: `GET /movements/current-period` está declarado antes de rutas dinámicas para evitar colisiones.)*

## 4. Reglas de Negocio y Seguridad
- **Aislamiento por usuario (Ownership)**:
  - `findByPeriod(userId, periodId)` verifica primero que el periodo exista y pertenezca a `userId`; si no, lanza `NotFoundException` (mitiga IDOR).
- **Apertura automática de periodo (resiliente a concurrencia)**:
  - Si al registrar un movimiento el usuario no tiene un periodo `OPEN`, `create()` crea uno automáticamente y vincula el movimiento. Ante un conflicto concurrente Prisma `P2002` (`"Period_userId_open_key"`), captura el error y re-consulta el periodo `OPEN` existente sin devolver HTTP 500.
- **Límite de monto**: `amount` está acotado entre `0.01` y `100000` (`MAX_MOVEMENT_AMOUNT`) con máximo 2 decimales para impedir montos absurdos u overflow.
- **Normalización de fechas (`BUSINESS_TIMEZONE = 'America/Guayaquil'`)**:
  - Si `dto.effectiveDate` viene en formato solo fecha (`YYYY-MM-DD`), se interpreta como `YYYY-MM-DDT00:00:00` en `America/Guayaquil` y se convierte a UTC con `fromZonedTime`.
  - Si `dto.effectiveDate` incluye componente de hora/ISO completo (ej. `2026-02-14T15:30:00.000Z`), se parsea directamente con `new Date(dto.effectiveDate)` validando que no sea `Invalid Date` (`BadRequestException`).
- **Serialización**: `amount` (`Prisma.Decimal`) se convierte a `number` y `effectiveDate` a ISO string en todas las respuestas.

## 5. Dependencias e Impacto en Base de Datos
- **Modelos Prisma**: `CashMovement`, `Period`.
- **Configuración**: `BUSINESS_TIMEZONE` (`src/config/timezone.config.ts`).
- **Módulos**: `PrismaModule`, `JwtAuthGuard`.

## 6. Riesgos Conocidos / Deuda Técnica
- No existen aún endpoints `PATCH /movements/:id` ni `DELETE /movements/:id` para corregir movimientos en periodos `OPEN`.
- **BD (Fase 2 — no destructivo)**: agregar índices compuestos en `CashMovement(periodId, effectiveDate)` y `CashMovement(userId, effectiveDate)` para acelerar consultas históricas y analítica.
- `GET /movements` sin paginación puede crecer indefinidamente; conviene añadir paginación y filtros por rango de fechas cuando escale el volumen.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Corregido IDOR en `GET /movements/period/:periodId` y corregido parseo de `effectiveDate` para soportar tanto `YYYY-MM-DD` como ISO 8601 completo sin producir `Invalid Date`.
- `2026-12-18`: Fase 3 — añadido `@Max(100000)` en `CreateMovementDto.amount` y manejo de concurrencia `P2002` al abrir periodo automáticamente en `MovementsService.create`.
