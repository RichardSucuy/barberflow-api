# SDD — Módulo Assistant

- **Ruta base**: `/assistant`
- **Ubicación**: `src/assistant/`
- **Estado**: `Activo (v1)`
- **Última actualización**: `2026-12-19`

---

## 1. Propósito y Responsabilidad
Provee un agente conversacional seguro en 2 pasos (STT + Interpretación estructurada + Confirmación idempotente) que permite al barbero dictar o escribir movimientos de caja y consultar el resumen del periodo `OPEN` actual, sin que el LLM calcule totales ni escriba directamente en `CashMovement`.

## 2. Estructura de Archivos
- `assistant.module.ts`: importa `PeriodsModule`, registra `AssistantController`, `AssistantService`, `AssistantQuotaService` y provee `AI_PROVIDER` → `GroqAiProvider`.
- `assistant.controller.ts`: expone rutas protegidas por `JwtAuthGuard` y documentadas con `@nestjs/swagger`.
- `assistant.service.ts`: orquestación de transcripción, interpretación, creación de propuestas `PENDING`, confirmación atómica/idempotente y cancelación.
- `assistant-quota.service.ts`: cuotas atómicas en PostgreSQL (`AssistantQuota`).
- `interfaces/ai-provider.interface.ts`: token `AI_PROVIDER`, interfaz `AiProvider` y tipos `AssistantIntent`.
- `providers/groq-ai.provider.ts`: implementación contra `https://api.groq.com/openai/v1/` con `fetch` nativo y `AbortSignal.timeout(25000)`.
- `utils/audio-validation.util.ts`: validación de tamaño (16 B a 4 MB) y *magic bytes* (WebM / MP4).
- `dto/interpret-text.dto.ts` y `dto/confirm-proposal.dto.ts`.

## 3. Contratos HTTP (Endpoints)

Todas las rutas requieren `Authorization: Bearer <token>`.

| Método | Ruta | Entrada / DTO | Respuesta | Errores |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/assistant/quota` | — *(solo lectura, no consume cuota)* | `{ audioUsed, audioLimit, audioRemaining, textUsed, textLimit, textRemaining }` | `401` |
| `POST` | `/assistant/transcribe` | `multipart/form-data` (`file`: WebM o MP4, 16 B–4 MB) | `{ text: string, quota: { audioRemaining, audioLimit, textRemaining, textLimit } }` | `400`, `401`, `429`, `502`, `503` |
| `POST` | `/assistant/interpret` | `InterpretTextDto` (`text`: 1..1200 chars) | `propose_movements` (`proposalId`, `expiresAt`, `movements`, `message`, `quota`), `summary` (`periodId`, `summary`, `message`, `quota`) o `question` (`message`, `quota`) | `400`, `401`, `429`, `502`, `503` |
| `POST` | `/assistant/proposals/:id/confirm` | `ConfirmProposalDto` (opcional `{ movements?: CreateMovementDto[] }`, 1..10 ítems) | `{ proposalId, status: 'DONE', idempotent: boolean, movements }` | `400` (cancelada, expirada o validación fallida), `401`, `404` |
| `POST` | `/assistant/proposals/:id/cancel` | Param `id` | `{ proposalId, status: 'CANCELLED' }` | `400` (ya `DONE`), `401`, `404` |

## 4. Reglas de Negocio y Seguridad
- **Mensajes deterministas en servidor (`interpret`)**:
  - `propose_movements`: sobrescribe `message` en el servidor indicando que la propuesta está pendiente de confirmación (nunca afirma que ya fueron registrados).
  - `summary`: construye `message` en el servidor con los montos reales (`totalIncome`, `totalLocalExpense`, `cashInBox`, `netPayment`) formateados a 2 decimales.
  - `question`: conserva el `message` devuelto por `AiProvider`.
- **Separación estricta IA vs. Contabilidad**:
  - `POST /assistant/interpret` **nunca** escribe en `CashMovement` y el LLM **nunca** calcula totales; `summary` consulta `PeriodsService` en el servidor.
  - `propose_movements` persiste `AssistantProposal` en estado `PENDING` con `expiresAt = now + 10 min` y mapea `EXPENSE` → `MovementType.LOCAL_EXPENSE`.
  - Intentos de editar, borrar o cerrar periodos en v1 se resuelven con `operation: 'question'`.
- **Confirmación atómica e idempotente (`POST /assistant/proposals/:id/confirm`)**:
  - Valida ownership (`userId`, `404` si no existe o es de otro usuario — protección IDOR).
  - Si ya está `DONE`, devuelve idempotentemente los movimientos ya creados (`resultMovementIds`) sin duplicar.
  - Si está `CANCELLED` o `expiresAt < now`, responde `400`.
  - Valida cada movimiento con `CreateMovementDto` (`@Min(0.01)`, `@Max(100000)`, tipo y fecha válidos).
  - Dentro de `prisma.$transaction`, reclama atómicamente `updateMany({ where: { id, userId, status: 'PENDING', expiresAt: { gte: now } }, data: { status: 'DONE' } })`, obtiene/abre el periodo `OPEN` (manejando `P2002`), inserta en `CashMovement` y guarda `resultMovementIds`.
- **Validación de audio**: mínimo 16 bytes, máximo 4_000_000 bytes (4 MB) y *magic bytes* WebM (`1A 45 DF A3`) o MP4 (`ftyp` en bytes 4..7).
- **Tope de fechas futuras (`effectiveDate <= mañana` en `America/Guayaquil`)**:
  - En `interpret`: si el LLM propone una fecha posterior a mañana, no se crea `AssistantProposal` y se responde `operation: 'question'` pidiendo una fecha válida.
  - En `confirmProposal`: rechaza con `400 Bad Request` si algún movimiento editado tiene fecha posterior a mañana.
- **Cuotas en PostgreSQL (incremento atómico con reset automático al expirar `expiresAt <= now`, antes de llamar a `AiProvider`)**:
  - `minute:<userId>`: máx. 10 req/min → `429`: *"Demasiadas consultas seguidas. Espera un minuto e intenta de nuevo."*
  - `day:<userId>:text`: máx. 50 interpretaciones/día → `429`: *"Alcanzaste el límite diario de mensajes de texto. Intenta nuevamente mañana."*
  - `day:<userId>:audio`: máx. 15 transcripciones/día → `429`: *"Alcanzaste el límite diario de notas de voz. Puedes seguir usando el asistente por texto."*
  - `GET /assistant/quota` reporta `used: 0` cuando una ventana diaria ya expiró y nunca consume cuota.
- **Proveedor Groq (`GroqAiProvider`)**:
  - STT: `whisper-large-v3-turbo` (`language: 'es'`, `response_format: 'json'`, 1..2000 chars).
  - LLM: `openai/gpt-oss-20b` por defecto (lista blanca: `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`), `tool_choice: 'none'` y *Structured Outputs* estrictos (`barberflow_intent`).
  - Errores: `429` sin exponer body crudo; JSON/esquema inválido → `502`; timeout (25 s)/red/5xx → `503`.

## 5. Dependencias e Impacto en Base de Datos
- **Modelos Prisma**: `AssistantProposal` (`AssistantProposalStatus`), `AssistantQuota`, `Period`, `CashMovement`.
- **Módulos**: `PeriodsModule`, `PrismaModule`, `ConfigModule`, `JwtAuthGuard`.

## 6. Riesgos Conocidos / Deuda Técnica
- En v1 el asistente solo propone altas (`propose_movements`) y consulta resumen (`summary`); edición/borrado/cierre asistido quedan para futuras versiones.
- En pruebas unitarias y E2E `AI_PROVIDER` se reemplaza por un mock determinista para no invocar la API real de Groq.

## 7. Historial de Cambios Relevantes
- `2026-12-19`: Fase 5 — creación inicial de `AssistantModule` (STT + Structured Outputs Groq, cuotas atómicas en PostgreSQL, confirmación idempotente en 2 pasos, pruebas unitarias y E2E reales contra `barberflow_test`).
