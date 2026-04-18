```
barberflow-api/
├── prisma/
│   └── schema.prisma              # Modelos: User, Period, CashMovement + enums
│
├── src/
│   ├── auth/
│   │   ├── dto/
│   │   │   ├── login.dto.ts              # Validación email + password
│   │   │   ├── register.dto.ts           # Validación name + email + password
│   │   │   └── google-auth.dto.ts        # Validación idToken de Google
│   │   │
│   │   ├── guards/
│   │   │   └── jwt-auth.guard.ts         # Protección de rutas con JWT
│   │   │
│   │   ├── strategies/
│   │   │   └── jwt.strategy.ts           # Decodifica JWT, inyecta user en req.user
│   │   │
│   │   ├── utils/
│   │   │   ├── password.util.ts          # hashPassword() con bcrypt
│   │   │   └── compare-password.util.ts  # comparePassword() verifica hash
│   │   │
│   │   ├── auth.controller.ts            # Endpoints: /register, /login, /google, /me
│   │   ├── auth.service.ts               # Lógica: crear user, validar credenciales, verificar Google token
│   │   └── auth.module.ts                # Configura JWT + providers
│   │
│   ├── movements/
│   │   ├── dto/
│   │   │   └── create-movement.dto.ts    # Validación: type, amount, effectiveDate, description
│   │   │
│   │   ├── movements.controller.ts       # Endpoints: POST /, GET /, GET /period/:id
│   │   ├── movements.service.ts          # Lógica: crear movement en periodo abierto, buscar por user/periodo
│   │   └── movements.module.ts           # Registra controller + service
│   │
│   ├── periods/
│   │   ├── periods.controller.ts         # Endpoints: GET /current, POST /:id/close, GET /, GET /:id
│   │   ├── periods.service.ts            # Lógica: abrir periodo automático, cerrar con cálculos (50/50, adelantos, préstamos)
│   │   └── periods.module.ts             # Registra controller + service
│   │
│   ├── prisma/
│   │   ├── prisma.service.ts             # Cliente Prisma global injectable
│   │   └── prisma.module.ts              # Exporta PrismaService
│   │
│   ├── app.module.ts                     # Importa todos los módulos + ConfigModule global
│   └── main.ts                           # Inicia NestJS en puerto 3000
│
├── .env                                   # Variables: DATABASE_URL, JWT_SECRET, JWT_EXPIRES_IN, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
└── package.json                           # Dependencias: NestJS, Prisma, bcrypt, JWT, google-auth-library
```

FUNCIONES POR ARCHIVO:
AUTH:
```txt
login.dto.ts: Valida que email sea válido y password exista
register.dto.ts: Valida name, email válido, password mínimo 8 chars
google-auth.dto.ts: Valida que idToken sea string
jwt-auth.guard.ts: Bloquea acceso si no hay JWT válido en header
jwt.strategy.ts: Extrae JWT del header, decodifica payload, inyecta {userId, email} en req.user
password.util.ts: Hashea password con bcrypt (10 rounds)
compare-password.util.ts: Compara password plano vs hash
auth.controller.ts: Expone rutas públicas (register, login, google) y protegida (/me)
auth.service.ts:

register(): Verifica email único, hashea password, crea User con authProvider=LOCAL
login(): Busca user, valida password, genera JWT
googleAuth(): Verifica idToken con Google API, crea/busca user, genera JWT
```

auth.module.ts: Configura JwtModule con secret y expiration del .env

MOVEMENTS:

create-movement.dto.ts: Valida type (enum), amount (>0.01), effectiveDate (ISO string), description (opcional)
movements.controller.ts:

```
POST /: Crea movement extrayendo userId de req.user
GET /: Lista todos los movements del user autenticado
GET /period/:periodId: Lista movements de un periodo específico
```

movements.service.ts:

```
create(): Busca periodo OPEN del user, si no existe lanza error, crea CashMovement vinculado al periodo
findByUser(): Lista movements ordenados por effectiveDate desc
findByPeriod(): Lista movements de un periodo ordenados por effectiveDate asc
```


PERIODS:

periods.controller.ts:

```
GET /current: Obtiene o crea periodo OPEN del user
POST /:periodId/close: Cierra periodo y calcula totales
GET /: Lista todos los periodos del user
GET /:periodId: Obtiene periodo con sus movements
```

periods.service.ts:

```
getOrCreateOpenPeriod(): Busca periodo OPEN, si no existe lo crea automáticamente
closePeriod(): Valida ownership, suma INCOME/ADVANCE/LOCAL_EXPENSE/POCKET_LOAN, calcula 50/50, resta adelantos, suma préstamos, actualiza status=CLOSED y closedAt
findByUser(): Lista periodos ordenados por creación desc
findById(): Obtiene periodo con movements incluidos
```


PRISMA:
```
prisma.service.ts: Extiende PrismaClient, maneja conexión/desconexión automática
prisma.module.ts: Exporta PrismaService como global
```

CORE:
```
app.module.ts: Registra ConfigModule (global), PrismaModule, AuthModule, MovementsModule, PeriodsModule
main.ts: Bootstrap de NestJS, habilita CORS, escucha puerto 3000
```

FLUJO COMPLETO:

```
User hace POST /auth/register o /auth/login → Recibe JWT
Frontend guarda JWT, lo envía en header Authorization: Bearer <token>
User hace GET /periods/current → Sistema abre periodo si no existe
User registra cortes/gastos con POST /movements → Se vinculan al periodo abierto
User hace POST /periods/:id/close → Sistema calcula totales y cierra periodo
Frontend muestra resultado del cierre
```

 -----------------------------------------------------------------------------------
 -----------------------------------------------------------------------------------
 -----------------------------------------------------------------------------------

 DOCUMENTACIÓN DE TROUBLESHOOTING - BARBERFLOW

1. DEPLOYMENT: VERCEL VS RAILWAY PARA NESTJS
Problema Original
Al intentar deployar NestJS en Vercel, el servidor crasheaba con FUNCTION_INVOCATION_FAILED.
Causa Raíz
Vercel está optimizado para Next.js y serverless functions, no para servidores persistentes como NestJS.
Solución Final
Vercel SÍ funciona para NestJS, pero requiere:

Ejecutar migraciones manualmente (no en start:prod)
package.json debe tener build commands correctos
Variables de entorno configuradas antes del deploy

Lección Aprendida
No usar Railway es opcional. Vercel funciona si:

Las migraciones se ejecutan manualmente: DATABASE_URL="..." npx prisma migrate deploy
El script start:prod NO incluye prisma migrate deploy (causa timeout en serverless)


2. ESTRUCTURA DE ARCHIVOS: dist/main vs dist/src/main
Problema
Error: Cannot find module '/app/dist/main' en producción, pero localmente sí compilaba.
Causa Raíz
NestJS compiló TypeScript en dist/src/main.js en lugar de dist/main.js por configuración incorrecta.
Solución
Opción A (rápida): Cambiar package.json:
```
json{
  "scripts": {
    "start:prod": "node dist/src/main"
  }
}
Opción B (correcta): Ajustar tsconfig.json:
json{
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"  // Agregar esto
  }
}
Lección Aprendida
Siempre verifica localmente que npm run build genere archivos en la ruta esperada ANTES de deployar.

4. DEPENDENCIES VS DEVDEPENDENCIES EN PRODUCCIÓN
Problema
En Railway, nest build no generaba el directorio dist/ aunque se ejecutaba.
Causa Raíz
Railway usa npm ci --omit=dev que ignora devDependencies. Los paquetes necesarios para compilar estaban en dev:

@nestjs/cli
typescript
ts-node
tsconfig-paths

Solución
Mover estos paquetes a dependencies:
json{
  "dependencies": {
    "@nestjs/cli": "^11.0.0",
    "typescript": "^5.9.3",
    "ts-node": "^10.9.2",
    "tsconfig-paths": "^4.2.0"
  }
}
```

Lección Aprendida
Regla: Todo lo que se necesite en npm run build debe estar en dependencies, no en devDependencies.

4. MIGRACIONES DE PRISMA EN SERVERLESS
Problema
Las migraciones en start:prod fallaban con Can't reach database server durante el build en Railway/Vercel.
Causa Raíz
Durante la fase de build, Railway/Vercel NO tienen acceso a la red interna (PostgreSQL).
Solución
Para Railway:
```
json{
  "scripts": {
    "build": "prisma generate && nest build",
    "start:prod": "prisma migrate deploy && node dist/src/main"
  }
}
Para Vercel (serverless):
json{
  "scripts": {
    "build": "prisma generate && nest build",
    "start:prod": "node dist/src/main"
  }
}
Y ejecutar migraciones MANUALMENTE desde local:
bashDATABASE_URL="postgresql://..." npx prisma migrate deploy
Lección Aprendida
Vercel serverless: Migraciones manuales desde local.
Railway (servidor persistente): Migraciones en start:prod.

6. TSCONFIG.JSON: MODULE NODENEXT
Problema Potencial
Configuración "module": "nodenext" puede causar incompatibilidades en builds de producción.
Solución Preventiva
Usar configuración estándar NestJS:
json{
  "compilerOptions": {
    "module": "commonjs",
    "moduleResolution": "node",
    "target": "ES2021"
  }
}
Lección Aprendida
Mantener configuraciones lo más cercanas a los defaults de NestJS para evitar edge cases en producción.

7. VARIABLES DE ENTORNO Y CORS
Problema
Error CORS al conectar frontend Vercel con backend.
Solución
Backend (main.ts):
typescriptapp.enableCors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
  methods: 'GET,POST,PUT,DELETE',
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
});
```

**Variables requeridas:**

**Backend:**
- `DATABASE_URL`
- `JWT_SECRET`
- `JWT_EXPIRES_IN`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `FRONTEND_URL` (URL de Vercel frontend)

**Frontend:**
- `NEXT_PUBLIC_API_URL` (URL del backend)
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`

### Lección Aprendida
Configurar TODAS las variables de entorno ANTES del primer deploy para evitar redeploys innecesarios.

---

## 7. GOOGLE OAUTH: ERRORES DE PROPAGACIÓN

### Problema
Errores en consola:
```
[GSI_LOGGER]: The given origin is not allowed
FedCM was disabled
Causa Raíz
Los cambios en Google Cloud Console (orígenes autorizados) tardan 10-15 minutos en propagarse.
Solución

Agregar en Google Cloud Console → Credentials:

http://localhost:3000 (desarrollo)
https://tu-app.vercel.app (producción)


Esperar 10-15 minutos
Mientras tanto, usar modo incógnito para evitar cache de FedCM

Lección Aprendida
Los errores de Google OAuth al inicio son normales. Si el botón aparece y el flujo funciona, ignorar warnings por 15min.

8. CHECKLIST PRE-DEPLOY
Antes de deployar a producción:
Backend:

 npm run build genera dist/ correctamente
 package.json tiene scripts build y start:prod correctos
 Paquetes de compilación en dependencies, no devDependencies
 Variables de entorno configuradas en la plataforma
 Migraciones ejecutadas manualmente (si Vercel) o en start:prod (si Railway)

Frontend:

 NEXT_PUBLIC_API_URL apunta al backend correcto
 NEXT_PUBLIC_GOOGLE_CLIENT_ID configurado
 Google Cloud Console tiene el origen de Vercel autorizado

Base de Datos:

 DATABASE_URL accesible desde la plataforma de deploy
 Migraciones ejecutadas (tablas creadas)
 Conexión probada con npx prisma studio desde local


9. COMANDOS ÚTILES PARA TROUBLESHOOTING
Verificar estructura de compilación:
bashnpm run build
ls -R dist/
Ejecutar migraciones en BD de producción:
bashDATABASE_URL="postgresql://user:pass@host:5432/db" npx prisma migrate deploy
Ver tablas en BD de producción:
bashDATABASE_URL="postgresql://..." npx prisma studio
Probar backend local con BD de producción:
bashDATABASE_URL="postgresql://..." npm run start:dev
 
