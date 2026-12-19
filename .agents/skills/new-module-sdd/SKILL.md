---
name: new-module-sdd
description: >-
  Guía paso a paso para crear un nuevo módulo NestJS en barberflow-api junto con
  su documento SDD, pruebas unitarias base y registro en el índice y arquitectura.
---

# Skill: Crear Nuevo Módulo con SDD

Usa este flujo cada vez que la aplicación escale con un nuevo módulo de dominio (ej. `barbers`, `services`, `appointments`, `reports`).

## Paso 1: Diseño previo (SDD-first)
1. Copia `docs/sdd/_template.md` a `docs/sdd/<modulo>.md`.
2. Define antes de codificar:
   - Responsabilidad única del módulo y fronteras con otros módulos.
   - Endpoints, DTOs, validaciones y códigos de error HTTP.
   - Reglas de autorización (ownership por `userId` o rol).
   - Impacto en `prisma/schema.prisma` (siempre migraciones aditivas y no destructivas).

## Paso 2: Implementación NestJS
1. Crea `src/<modulo>/` con `<modulo>.module.ts`, `<modulo>.controller.ts`, `<modulo>.service.ts`, `dto/`, y `*.spec.ts`.
2. Registra el módulo en `src/app.module.ts`.
3. Garantiza:
   - `JwtAuthGuard` en rutas privadas y validación de ownership en el servicio.
   - `Prisma.Decimal` para montos monetarios.
   - `BUSINESS_TIMEZONE` para fechas de negocio.
   - DTOs con `class-validator` para body y query params.

## Paso 3: Cierre y sincronización
1. Ejecuta `npm run build` y `npm test`.
2. Actualiza `docs/sdd/<modulo>.md` con los detalles finales implementados.
3. Registra el módulo en `docs/sdd/00-index.md`, `docs/ARCHITECTURE.md` y `README.md`.
4. Entrega el mensaje de commit sugerido (sin ejecutar `git commit`).
