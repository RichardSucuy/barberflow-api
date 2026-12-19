# Arquitectura y Stack — BarberFlow API

Documento transversal de arquitectura, stack tecnológico, modelo de datos, reglas de negocio globales y decisiones técnicas (ADRs) para escalar `barberflow-api` de forma segura.

---

## 1. Stack Tecnológico

| Capa | Tecnología | Versión | Rol |
| :--- | :--- | :--- | :--- |
| Runtime | Node.js + TypeScript | TS `^5.7.3` | Ejecución del servidor y tipado estático |
| Framework | NestJS (`@nestjs/core`, `platform-express`) | `^11.0.1` | Arquitectura modular, DI, guards, pipes |
| ORM / BD | Prisma + `@prisma/adapter-pg` + `pg` + PostgreSQL | Prisma `^7.4.0` | Acceso a datos tipado con pool de conexiones |
| Autenticación | `@nestjs/jwt`, `passport-jwt`, `bcrypt`, `google-auth-library` | JWT `^11.0.2` | JWT Bearer + hashing bcrypt + verificación Google ID Token |
| Validación | `class-validator`, `class-transformer` | `^0.14.3` | Validación estricta de DTOs en `ValidationPipe` global |
| Documentación API | `@nestjs/swagger` | `^11.0.0` | OpenAPI / Swagger UI en `/docs` (deshabilitado en `NODE_ENV=production`) |
| Fechas / TZ | `date-fns`, `date-fns-tz` | `^4.1.0` / `^3.2.0` | Normalización de fechas en `America/Guayaquil` |
| Testing | Jest, `ts-jest`, `supertest` | Jest `^30.0.0` | Pruebas unitarias y E2E |

---

## 2. Arquitectura de Alto Nivel

```mermaid
flowchart LR
    FE["Frontend (Next.js / Vercel)"] -->|HTTPS + Bearer JWT| API["NestJS API (main.ts)"]
    API --> AUTH["AuthModule (/auth)"]
    API --> PER["PeriodsModule (/periods)"]
    API --> MOV["MovementsModule (/movements)"]
    API --> ASS["AssistantModule (/assistant)"]
    AUTH --> PRISMA["PrismaModule (Global)"]
    PER --> PRISMA
    MOV --> PRISMA
    ASS --> PRISMA
    ASS --> PER
    AUTH -->|verifyIdToken| GOOGLE["Google OAuth2 API"]
    ASS -->|STT + JSON Schema| GROQ["Groq API (AiProvider)"]
    PRISMA -->|pg.Pool + PrismaPg| PG[("PostgreSQL")]
```

### Configuración Global (`src/main.ts` y `src/app.module.ts`)
- **`ConfigModule.forRoot({ isGlobal: true, envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' })`**: carga variables de entorno para toda la aplicación y aísla `.env.test` en pruebas E2E.
- **CORS**: habilitado antes de los pipes mediante `src/config/cors.config.ts`; admite uno o varios orígenes separados por coma en `FRONTEND_URL` (default `http://localhost:3000`), `credentials: true` y métodos `GET,POST,PUT,PATCH,DELETE,OPTIONS`.
- **ValidationPipe global**:
  - `whitelist: true` (elimina propiedades no declaradas en el DTO).
  - `forbidNonWhitelisted: true` (responde `400` si llegan propiedades extra).
  - `transform: true` + `enableImplicitConversion: true`.
- **Graceful shutdown**: `app.enableShutdownHooks()` conectado a `PrismaService.onModuleDestroy()` (cierra `$disconnect()` y `pg.Pool.end()`).
- **Swagger / OpenAPI**: habilitado en `/docs` con `BearerAuth` únicamente cuando `process.env.NODE_ENV !== 'production'`.
- **Puerto**: `PORT ?? APP_PORT ?? 3001`.

---

## 3. Modelo de Datos (ERD)

```mermaid
erDiagram
    User ||--o{ Period : "owns"
    User ||--o{ CashMovement : "registers"
    User ||--o{ AssistantProposal : "creates"
    Period ||--o{ CashMovement : "groups"

    User {
        uuid id PK
        string name
        string email UK
        string passwordHash "nullable (OAuth)"
        AuthProvider authProvider "LOCAL | GOOGLE | APPLE"
        string providerId "nullable"
        datetime createdAt
        datetime updatedAt
    }

    Period {
        uuid id PK
        uuid userId FK
        PeriodStatus status "OPEN | CLOSED"
        datetime closedAt "nullable"
        decimal totalIncome "nullable Decimal(14,2) snapshot"
        decimal totalAdvance "nullable Decimal(14,2) snapshot"
        decimal totalLocalExpense "nullable Decimal(14,2) snapshot"
        decimal totalPocketLoan "nullable Decimal(14,2) snapshot"
        decimal workerShare "nullable Decimal(14,2) snapshot"
        decimal ownerShare "nullable Decimal(14,2) snapshot"
        decimal netPayment "nullable Decimal(14,2) snapshot"
        decimal cashInBox "nullable Decimal(14,2) snapshot"
        decimal ownerTakesFromCash "nullable Decimal(14,2) snapshot"
        datetime createdAt
    }

    CashMovement {
        uuid id PK
        uuid userId FK
        uuid periodId FK "nullable"
        MovementType type "INCOME | ADVANCE | LOCAL_EXPENSE | POCKET_LOAN"
        decimal amount "Decimal(10,2)"
        datetime effectiveDate "UTC normalizado desde BUSINESS_TIMEZONE"
        string description "nullable"
        datetime deletedAt "nullable (soft delete auditable)"
        datetime createdAt
        datetime updatedAt
    }
```

---

## 4. Reglas de Negocio Globales

### 4.1 Liquidación Financiera de Periodos (50/50)
Todos los cálculos se realizan con **`Prisma.Decimal`** (precisión exacta de moneda, sin flotantes binarios):

- `totalIncome` = suma de movimientos `INCOME` (cortes/servicios)
- `totalAdvance` = suma de movimientos `ADVANCE` (adelantos personales)
- `totalLocalExpense` = suma de movimientos `LOCAL_EXPENSE` (gastos del local)
- `totalPocketLoan` = suma de movimientos `POCKET_LOAN` (dinero puesto del bolsillo del barbero)
- `workerShare` = `ROUND_HALF_UP(totalIncome / 2, 2)`
- `ownerShare` = `totalIncome - workerShare` *(garantiza `workerShare + ownerShare = totalIncome` en centavos impares, ej. `15.01 → 7.51 / 7.50`)*
- `netPayment` = `workerShare - totalAdvance + totalPocketLoan`
- `cashInBox` = `totalIncome - totalAdvance - totalLocalExpense`
- `ownerTakesFromCash` = `cashInBox - netPayment`

Al cerrar un periodo, las 9 métricas se persisten atómicamente como snapshot `DECIMAL(14, 2)` en `Period` (dentro de una transacción con verificación `status = 'OPEN'`), permitiendo lecturas paginadas sin releer `CashMovement` (con fallback en vivo solo para registros históricos aún sin snapshot).

### 4.2 Zona Horaria de Negocio
- Definida en `src/config/timezone.config.ts`: `BUSINESS_TIMEZONE = 'America/Guayaquil'`.
- Las fechas recibidas como `YYYY-MM-DD` se interpretan a las `00:00:00` en `America/Guayaquil` y se persisten en UTC. Si llega un timestamp ISO completo con hora/zona horaria, se parsea directamente como instante ISO válido.

### 4.3 Seguridad y Aislamiento por Usuario (Multi-tenant lógico)
- Cada usuario opera estrictamente sobre sus propios `Period` y `CashMovement`.
- Todos los endpoints de `/periods` y `/movements` están protegidos con `JwtAuthGuard` y validan ownership contra `req.user.userId`.

---

## 5. Variables de Entorno

| Variable | Obligatoria | Default | Uso |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Sí | — | Cadena de conexión PostgreSQL (`pg.Pool` y Prisma CLI). |
| `JWT_SECRET` | Sí | — | Clave de firma y verificación de tokens JWT. |
| `JWT_EXPIRES_IN` | Sí | — | Expiración del JWT (ej. `7d`, `24h`). |
| `GOOGLE_CLIENT_ID` | Sí (si usa Google Auth) | — | Audience para verificar `idToken` con Google OAuth2. |
| `GROQ_API_KEY` | Sí (si usa Assistant) | — | API key para Groq STT (`whisper-large-v3-turbo`) y Structured Outputs. |
| `GROQ_ASSISTANT_MODEL` | No | `openai/gpt-oss-20b` | Modelo LLM permitido (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`). |
| `FRONTEND_URL` | No | `http://localhost:3000` | Origen(es) permitidos por CORS (separados por coma). |
| `PORT` / `APP_PORT` | No | `3001` | Puerto HTTP donde escucha NestJS. |

Plantilla oficial: [.env.example](../.env.example).

---

## 6. Decisiones Técnicas (ADR Ligero)

- **ADR-001 — Prisma 7 con `@prisma/adapter-pg` y `pg.Pool`**: evita abrir conexiones por consulta y mejora el rendimiento bajo concurrencia en servidores persistentes.
- **ADR-002 — Cálculos con `Prisma.Decimal`**: evita errores de precisión de punto flotante en liquidaciones de caja; la conversión a `number` ocurre únicamente al serializar respuestas JSON.
- **ADR-003 — Migraciones estrictamente aditivas en producción**: dado que la aplicación ya almacena datos reales de clientes usados para consulta histórica y analítica, está prohibido borrar o truncar datos existentes; toda evolución del esquema debe ser aditiva + *backfill* controlado.
- **ADR-004 — Documentación SDD por módulo + Harness `AGENTS.md`**: garantiza que el diseño y los contratos se mantengan sincronizados con el código conforme se agreguen nuevos módulos.

---

## 7. Hoja de Ruta Recomendada para Escalar

1. **BD no destructiva (Fase 2)**: agregar índices compuestos en `Period` y `CashMovement`, índice único parcial para garantizar máximo 1 periodo `OPEN` por usuario, y columnas opcionales de *snapshot* financiero en `Period` (con backfill desde `CashMovement` sin borrar historial).
2. **Operaciones CRUD completas**: agregar `PATCH`/`DELETE` de movimientos solo cuando el periodo esté `OPEN`.
3. **Analítica dedicada (`/analytics` o `/reports`)**: consultas agregadas por rango de fechas, mes y tipo de movimiento aprovechando los índices de `effectiveDate`.
4. **OpenAPI / Swagger (`@nestjs/swagger`)**: publicar documentación interactiva generada desde DTOs.
5. **Hardening adicional**: `helmet`, `@nestjs/throttler` en `/auth/*`, y validación de variables de entorno al arranque.
