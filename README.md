# BarberFlow API

API backend en **NestJS + Prisma + PostgreSQL** para la gestión financiera de barberías: autenticación de usuarios (local y Google OAuth), apertura/cierre de periodos de caja y registro de movimientos diarios con liquidación 50/50, adelantos, gastos de local y préstamos de bolsillo.

---

## Inicio Rápido

```bash
# 1. Instalar dependencias (ejecuta prisma generate en postinstall)
npm install

# 2. Configurar variables de entorno
cp .env.example .env

# 3. Aplicar migraciones a PostgreSQL
npx prisma migrate deploy

# 4. Levantar en desarrollo (puerto por defecto: 3001)
npm run start:dev
```

### Scripts principales

| Comando | Descripción |
| :--- | :--- |
| `npm run start:dev` | Inicia el servidor en modo watch (`PORT` o `3001`). |
| `npm run build` | Ejecuta `prisma generate && nest build`. |
| `npm run start:prod` | Ejecuta `prisma migrate deploy && node dist/src/main.js`. |
| `npm test` | Ejecuta pruebas unitarias con Jest. |
| `npm run test:e2e` | Ejecuta pruebas E2E reales contra PostgreSQL local usando `.env.test` (con candado estricto: solo `localhost`/`127.0.0.1` y BD `*_test`). |
| `npm run lint` | Ejecuta ESLint con auto-fix. |

---

## Mapa de Módulos

| Módulo | Ruta base | Responsabilidad | SDD |
| :--- | :--- | :--- | :--- |
| **Auth** | `/auth` | Registro local, login, Google OAuth (ID Token) y perfil autenticado (`/me`) con JWT. | [auth.md](docs/sdd/auth.md) |
| **Periods** | `/periods` | Ciclo de vida de periodos (`OPEN` / `CLOSED`), cierre con liquidación 50/50 e historial paginado. | [periods.md](docs/sdd/periods.md) |
| **Movements** | `/movements` | CRUD auditable de movimientos de caja (`POST`, `GET`, `PATCH`, `DELETE` con soft delete `deletedAt`) en zona horaria de negocio. | [movements.md](docs/sdd/movements.md) |
| **Assistant** | `/assistant` | Agente conversacional v1 (STT + interpretación estructurada Groq + confirmación idempotente en 2 pasos + cuotas en BD). | [assistant.md](docs/sdd/assistant.md) |
| **Prisma / DB** | *(interno)* | Conexión PostgreSQL con pool (`pg` + `@prisma/adapter-pg`), esquema y migraciones. | [prisma-database.md](docs/sdd/prisma-database.md) |

> **Swagger / OpenAPI**: disponible en `http://localhost:3001/docs` cuando `NODE_ENV !== 'production'`.

---

## Documentación del Proyecto

- **Arquitectura, Stack y Reglas Globales**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Índice de SDDs por Módulo**: [docs/sdd/00-index.md](docs/sdd/00-index.md)
- **Guía de Despliegue y Troubleshooting (Railway / Vercel / OAuth)**: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Contrato y Harness para Agentes**: [AGENTS.md](AGENTS.md)
