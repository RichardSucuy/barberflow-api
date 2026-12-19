# SDD — Módulo Auth

- **Ruta base**: `/auth`
- **Ubicación**: `src/auth/`
- **Estado**: `Activo`
- **Última actualización**: `2026-12-18`

---

## 1. Propósito y Responsabilidad
Gestiona el registro de usuarios, autenticación con credenciales locales (`email` + `password`), autenticación con Google OAuth (`idToken`), emisión de tokens JWT y consulta del perfil autenticado.

## 2. Estructura de Archivos
- `auth.module.ts`: registra `JwtModule.registerAsync`, `AuthController`, `AuthService` y `JwtStrategy`.
- `auth.controller.ts`: expone `/auth/register`, `/auth/login`, `/auth/google` y `/auth/me`.
- `auth.service.ts`: lógica de registro, login, verificación de Google ID Token y búsqueda de perfil.
- `dto/register.dto.ts`, `dto/login.dto.ts`, `dto/google-auth.dto.ts`.
- `guard/jwt-auth.guard.ts`: guard basado en `AuthGuard('jwt')`.
- `strategies/jwt.strategy.ts`: extrae Bearer JWT, valida con `JWT_SECRET` e inyecta `{ userId, email }` en `req.user`.
- `utils/password.util.ts` y `utils/compare-password.util.ts`: hashing y comparación con `bcrypt` (10 rounds).

## 3. Contratos HTTP (Endpoints)

| Método | Ruta | Auth | DTO / Entrada | Respuesta | Errores |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `POST` | `/auth/register` | Pública | `RegisterDto` (`name`, `email`, `password` min 8) | `{ id, email, name }` | `400`, `409` (email duplicado) |
| `POST` | `/auth/login` | Pública | `LoginDto` (`email`, `password`) | `{ accessToken, user: { id, email, name } }` | `400`, `401` (credenciales inválidas) |
| `POST` | `/auth/google` | Pública | `GoogleAuthDto` (`idToken`) | `{ accessToken, user: { id, email, name } }` | `400`, `401` (token inválido o email no verificado) |
| `GET` | `/auth/me` | JWT | Header `Authorization: Bearer <token>` | `{ userId, email, name }` | `401` |

## 4. Reglas de Negocio y Seguridad
- **Unicidad de email**: se valida antes de crear el usuario (`ConflictException` si existe).
- **Contraseñas**: se almacenan únicamente como hash `bcrypt` (`passwordHash`). Usuarios creados solo por OAuth tienen `passwordHash = null` y no pueden hacer login local.
- **Google OAuth**:
  - Verifica `idToken` contra `GOOGLE_CLIENT_ID` mediante `OAuth2Client.verifyIdToken`.
  - Requiere `payload.email` y `payload.email_verified === true`; si falla la verificación del token o no está verificado, responde `401 UnauthorizedException`.
  - Si el usuario ya existe (por ejemplo, creado inicialmente como `LOCAL`) y no tiene `providerId`, vincula `providerId = payload.sub` al validar el email verificado por Google.
- **Payload JWT**: `{ sub: user.id, email: user.email, name: user.name }`.

## 5. Dependencias e Impacto en Base de Datos
- **Modelo Prisma**: `User` (`AuthProvider`: `LOCAL`, `GOOGLE`, `APPLE`).
- **Módulos**: `PrismaModule`, `ConfigModule`, `JwtModule`.

## 6. Riesgos Conocidos / Deuda Técnica
- Pendiente agregar rate limiting (`@nestjs/throttler`) en `/auth/login` y `/auth/register`.
- Pendiente definir flujo de refresh token o revocación de sesiones si se requiere al escalar.
- `AuthProvider.APPLE` existe en el enum de Prisma pero aún no tiene endpoint implementado.

## 7. Historial de Cambios Relevantes
- `2026-12-18`: Validación de `email_verified` en Google OAuth, captura de errores de `verifyIdToken` como `401 UnauthorizedException` y vinculación segura de `providerId`. Documentación SDD inicial.
- `2026-12-19`: Agregadas pruebas unitarias y E2E reales (`barberflow_test`) verificando que tokens de Google inválidos/expirados devuelven `401 Unauthorized` (nunca `500`).
