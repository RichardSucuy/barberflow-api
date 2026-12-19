# Índice de Documentos SDD (Software Design Documents)

Catálogo vivo de todos los módulos de `barberflow-api`. Cada vez que se cree o modifique un módulo, este índice y su SDD correspondiente deben mantenerse actualizados (ver [AGENTS.md](../../AGENTS.md)).

| Módulo | Documento SDD | Estado | Rutas / Alcance | Dependencias internas |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | [auth.md](auth.md) | Activo | `/auth/*` | `PrismaModule`, `ConfigModule`, `JwtModule` |
| **Periods** | [periods.md](periods.md) | Activo | `/periods/*` | `PrismaModule`, `JwtAuthGuard` |
| **Movements** | [movements.md](movements.md) | Activo | `/movements/*` | `PrismaModule`, `JwtAuthGuard`, `timezone.config` |
| **Assistant** | [assistant.md](assistant.md) | Activo (v1) | `/assistant/*` | `PeriodsModule`, `PrismaModule`, `ConfigModule`, `JwtAuthGuard` |
| **Prisma / Database** | [prisma-database.md](prisma-database.md) | Activo | Capa de datos global | `ConfigModule`, PostgreSQL |

## Plantilla para nuevos módulos

- Usar [_template.md](_template.md) junto con la skill `.agents/skills/new-module-sdd/SKILL.md`.
