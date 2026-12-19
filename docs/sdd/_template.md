# SDD — Módulo `<Nombre>`

- **Ruta base**: `/<ruta>`
- **Ubicación**: `src/<modulo>/`
- **Estado**: `Borrador | Activo | Deprecado`
- **Última actualización**: `YYYY-MM-DD`

---

## 1. Propósito y Responsabilidad
Describe en 2–4 líneas qué problema resuelve este módulo y qué queda fuera de su alcance.

## 2. Estructura de Archivos
- `<modulo>.module.ts`
- `<modulo>.controller.ts`
- `<modulo>.service.ts`
- `dto/...`

## 3. Contratos HTTP (Endpoints)

| Método | Ruta | Auth | DTO / Query | Respuesta | Errores |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `GET` | `/<ruta>` | JWT | — | `200` | `401` |

## 4. Reglas de Negocio y Seguridad
- Validación de ownership (`req.user.userId`).
- Invariantes de dominio y manejo de montos (`Prisma.Decimal`) / fechas (`BUSINESS_TIMEZONE`).

## 5. Dependencias e Impacto en Base de Datos
- Tablas/modelos de Prisma que lee o escribe.
- Módulos de los que depende.

## 6. Riesgos Conocidos / Deuda Técnica
- Lista de mejoras pendientes o limitaciones actuales.

## 7. Historial de Cambios Relevantes
- `YYYY-MM-DD`: creación inicial del módulo.
