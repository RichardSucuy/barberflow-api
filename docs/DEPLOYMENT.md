# Guía de Despliegue y Troubleshooting — BarberFlow API

Consolidado de buenas prácticas y problemas conocidos al desplegar `barberflow-api` en entornos productivos (Railway / Vercel) junto al frontend en Next.js.

---

## 1. Railway vs. Vercel para NestJS

| Aspecto | Railway (Recomendado para NestJS) | Vercel (Serverless) |
| :--- | :--- | :--- |
| Modelo de ejecución | Servidor persistente (ideal para NestJS + `pg.Pool`) | Funciones serverless (cold starts, timeouts cortos) |
| Migraciones Prisma | En `start:prod`: `prisma migrate deploy && node dist/src/main.js` | Ejecutar **manualmente** antes del deploy; NO poner en `start:prod` |
| Red privada a PostgreSQL | Disponible en runtime (no en build) | Requiere conexión pública / pooler (ej. Neon, Supabase, PgBouncer) |

---

## 2. Problemas Conocidos y Soluciones

### 2.1 `Cannot find module '/app/dist/main'`
- **Causa**: con `tsconfig.json` actual (`outDir: "./dist"` sin `rootDir: "./src"`), NestJS compila la entrada en `dist/src/main.js`.
- **Verificación**: confirmar que `package.json` tenga `"start:prod": "prisma migrate deploy && node dist/src/main.js"` y comprobar localmente con `npm run build`.

### 2.2 `nest build` no genera `dist/` en entornos que omiten `devDependencies`
- **Causa**: plataformas que ejecutan `npm ci --omit=dev` antes del build no instalan `@nestjs/cli` ni `typescript` si están solo en `devDependencies`.
- **Solución**: asegurar que la fase de build instale `devDependencies` (configuración de Railway/Nixpacks o Dockerfile multi-stage) antes de podar dependencias de producción.

### 2.3 `Can't reach database server` durante el build
- **Causa**: durante la fase de compilación no hay acceso a la red privada de PostgreSQL.
- **Solución**:
  - `build`: solo `prisma generate && nest build` (no requiere conexión a BD).
  - `start:prod` (Railway): `prisma migrate deploy && node dist/src/main.js`.
  - Serverless (Vercel): ejecutar migraciones manualmente desde local/CI:
    ```bash
    DATABASE_URL="postgresql://..." npx prisma migrate deploy
    ```

### 2.4 Errores de CORS entre Frontend y Backend
- Configurar `FRONTEND_URL` en el backend con el origen exacto del frontend (sin slash final), o múltiples orígenes separados por coma:
  ```env
  FRONTEND_URL="https://tu-app.vercel.app,http://localhost:3000"
  ```

### 2.5 Google OAuth: `The given origin is not allowed` / `FedCM`
- Agregar `http://localhost:3000` y el dominio productivo en **Google Cloud Console → Credentials → Authorized JavaScript origins**.
- Los cambios tardan 10–15 minutos en propagarse; probar en ventana de incógnito para evitar caché de FedCM.

---

## 3. Checklist Pre-Deploy

### Backend
- [ ] `npm run build` genera `dist/src/main.js` sin errores.
- [ ] `npm test` pasa correctamente.
- [ ] Variables de entorno cargadas en la plataforma (ver [.env.example](../.env.example)).
- [ ] Migraciones verificadas (respaldo previo si hay cambios de esquema en BD productiva).

### Frontend
- [ ] `NEXT_PUBLIC_API_URL` apunta a la URL del backend.
- [ ] `NEXT_PUBLIC_GOOGLE_CLIENT_ID` coincide con `GOOGLE_CLIENT_ID` del backend.
- [ ] Origen productivo autorizado en Google Cloud Console.

---

## 4. Comandos Útiles de Diagnóstico

```bash
# Verificar compilación local
npm run build

# Aplicar migraciones contra BD específica (con precaución en producción)
DATABASE_URL="postgresql://user:pass@host:5432/db" npx prisma migrate deploy

# Inspeccionar estado de migraciones sin modificar la BD
DATABASE_URL="postgresql://user:pass@host:5432/db" npx prisma migrate status

# Abrir Prisma Studio contra una BD
DATABASE_URL="postgresql://..." npx prisma studio
```
