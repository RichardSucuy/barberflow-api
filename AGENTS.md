# BarberFlow API — Agent Harness & Engineering Contract

Este archivo define las reglas obligatorias que todo agente debe seguir al trabajar en `barberflow-api`.

## 1. Documentación Viva (SDD + Arquitectura + Resumen)

Cada vez que realices cambios en código (`src/`), esquema de base de datos (`prisma/`) o configuración del proyecto, **DEBE** actualizarse la documentación en la misma sesión:

1. **SDD del módulo afectado (`docs/sdd/<modulo>.md`)**:
   - Cambios en `src/auth/**` → actualizar `docs/sdd/auth.md`
   - Cambios en `src/periods/**` → actualizar `docs/sdd/periods.md`
   - Cambios en `src/movements/**` → actualizar `docs/sdd/movements.md`
   - Cambios en `src/prisma/**` o `prisma/**` → actualizar `docs/sdd/prisma-database.md`
   - Módulo nuevo → crear `docs/sdd/<nuevo-modulo>.md` a partir de `docs/sdd/_template.md` y registrarlo en `docs/sdd/00-index.md`.
2. **Arquitectura (`docs/ARCHITECTURE.md`)**:
   - Actualizar cuando cambien el stack, dependencias clave, variables de entorno, modelo de datos, reglas financieras globales, seguridad o flujo de autenticación.
3. **Resumen principal (`README.md`)**:
   - Actualizar cuando cambien el mapa de módulos, endpoints principales, scripts de `package.json`, puerto por defecto o pasos de inicio rápido.
4. **Despliegue (`docs/DEPLOYMENT.md`)**:
   - Actualizar cuando cambien scripts de build/prod, migraciones, CORS o requisitos de despliegue.

Para el procedimiento completo de sincronización usa la skill local `sync-sdd-docs` (`.agents/skills/sync-sdd-docs/SKILL.md`).

## 2. Regla de Git y Commits (OBLIGATORIA)

- **NUNCA** ejecutes `git commit` ni `git push` de forma automática, salvo que el usuario lo ordene explícitamente en ese turno.
- Al finalizar cualquier tarea que haya modificado archivos del repositorio, **SIEMPRE** incluye al final de tu respuesta una sección `### Commit sugerido` con un mensaje listo para copiar siguiendo **Conventional Commits**:
  - Formato: `<type>(<scope>): <resumen imperativo en minúsculas>`
  - Tipos válidos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `security`, `build`, `ci`
  - Alcances comunes: `auth`, `periods`, `movements`, `prisma`, `docs`, `harness`, `config`, `deps`
  - Si hay cambios grandes, incluye un cuerpo breve (2–4 viñetas) explicando el qué y el porqué.

## 3. Higiene de `.gitignore`, Secretos y Variables de Entorno

- Nunca versionar `.env`, `.env.*.local`, respaldos (`*.bak`, `*.dump`, `*.sql`), logs ni credenciales.
- Si se agrega, renombra o elimina una variable de entorno en código, actualizar obligatoriamente `.env.example` y la tabla de variables en `docs/ARCHITECTURE.md`.

## 4. Reglas Técnicas del Proyecto

- **Autorización / Ownership**: Todo endpoint protegido con `JwtAuthGuard` que acceda a un recurso por ID (`:periodId`, `:movementId`, etc.) **debe** validar que el recurso pertenece a `req.user.userId` (lanzar `NotFoundException` o `ForbiddenException`, nunca filtrar datos de terceros).
- **Precisión monetaria**: Todos los cálculos de dinero (`INCOME`, `ADVANCE`, `LOCAL_EXPENSE`, `POCKET_LOAN`, `50/50`, `netPayment`, `cashInBox`) deben hacerse con `Prisma.Decimal`, nunca con aritmética flotante de `Number`. Convertir a `number` únicamente en la capa de serialización de respuesta.
- **Zona horaria**: Toda fecha de negocio debe normalizarse respetando `BUSINESS_TIMEZONE` (`src/config/timezone.config.ts`, actualmente `America/Guayaquil`).
- **Base de datos en producción**: La aplicación está en uso real. Toda migración de Prisma debe ser **aditiva y no destructiva** (no borrar ni truncar tablas/columnas con datos históricos). Si un cambio requiere reestructurar datos existentes, documentar primero el plan de migración y backfill antes de aplicarlo.
- **Validación de entrada**: Usar DTOs con `class-validator` (`ValidationPipe` global con `whitelist: true` y `forbidNonWhitelisted: true`), incluyendo query params de paginación con límites seguros.
- **Verificación mínima**: Antes de entregar cambios de código, ejecutar `npm run build` y `npm test` (cuando las dependencias estén instaladas) y reportar el resultado.
