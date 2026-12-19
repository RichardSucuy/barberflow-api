---
name: sync-sdd-docs
description: >-
  Audita los cambios actuales del repositorio (git status / git diff), actualiza
  los documentos SDD por módulo, ARCHITECTURE.md, DEPLOYMENT.md y README.md, y
  redacta el mensaje de commit sugerido sin ejecutar git commit.
---

# Skill: Sincronizar Documentación SDD y Sugerir Commit

Usa este procedimiento al finalizar cualquier cambio en `barberflow-api`.

## Paso 1: Auditar cambios reales
Ejecuta `git status --short` y `git diff --stat` para identificar exactamente qué archivos se crearon, modificaron o eliminaron.

## Paso 2: Mapear archivos modificados a documentación
Revisa cada ruta modificada y actualiza el documento correspondiente:

| Ruta modificada | Documentos a revisar/actualizar |
| :--- | :--- |
| `src/auth/**` | `docs/sdd/auth.md` |
| `src/periods/**` | `docs/sdd/periods.md` |
| `src/movements/**` | `docs/sdd/movements.md` |
| `src/prisma/**`, `prisma/**` | `docs/sdd/prisma-database.md`, `docs/ARCHITECTURE.md` |
| `src/config/**`, `src/main.ts`, `src/app.module.ts` | `docs/ARCHITECTURE.md`, `README.md` |
| `package.json`, `tsconfig.json` | `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`, `README.md` |
| Nuevo módulo `src/<nombre>/**` | Crear `docs/sdd/<nombre>.md` desde `docs/sdd/_template.md`, actualizar `docs/sdd/00-index.md`, `docs/ARCHITECTURE.md` y `README.md` |
| Variables de entorno nuevas/modificadas | `.env.example`, `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md` |

## Paso 3: Checklist de consistencia
- [ ] Todos los endpoints del controlador coinciden con la tabla del SDD (método, ruta, auth, DTO, respuesta, errores).
- [ ] Las reglas de negocio y casos borde están reflejados con exactitud.
- [ ] Los riesgos resueltos se movieron de "Riesgos / Deuda técnica" al historial o se marcaron resueltos.
- [ ] `docs/sdd/00-index.md` refleja el estado actual de cada módulo.
- [ ] `README.md` sigue siendo conciso y refleja el mapa actual de módulos y scripts.
- [ ] No hay archivos sensibles (`.env`, `*.bak`, `*.sql`, dumps) sin ignorar en `git status`.

## Paso 4: Sugerir commit (NO ejecutar `git commit`)
Redacta al final de tu respuesta un bloque de código con el commit en formato **Conventional Commits**:

```text
<type>(<scope>): <resumen corto en imperativo>

- <cambio clave 1>
- <cambio clave 2>
```

Si los cambios abarcan varios propósitos independientes (ej. docs/harness + fixes de código), sugiere commits separados o uno consolidado según convenga, aclarando que **no se ejecutó `git commit`**.
