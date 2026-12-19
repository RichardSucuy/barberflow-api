import * as path from 'path';
import * as dotenv from 'dotenv';

process.env.NODE_ENV = 'test';

const envTestPath = path.resolve(__dirname, '../.env.test');
const result = dotenv.config({ path: envTestPath, override: true });

if (result.error) {
  throw new Error(
    `[E2E SAFETY LOCK] No se pudo cargar .env.test en ${envTestPath}: ${result.error.message}`,
  );
}

if (!process.env.JWT_EXPIRES_IN) {
  process.env.JWT_EXPIRES_IN = '1h';
}

export function assertSafeTestDatabaseUrl(rawUrl: string | undefined): void {
  if (!rawUrl) {
    throw new Error(
      '[E2E SAFETY LOCK] DATABASE_URL no está definida en .env.test. Abortando pruebas E2E.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(
      '[E2E SAFETY LOCK] DATABASE_URL no tiene un formato de URL válido. Abortando pruebas E2E.',
    );
  }

  const allowedHosts = new Set(['localhost', '127.0.0.1']);
  if (!allowedHosts.has(parsed.hostname)) {
    throw new Error(
      `[E2E SAFETY LOCK] Host no permitido para E2E: "${parsed.hostname}". Solo se permite localhost o 127.0.0.1.`,
    );
  }

  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `[E2E SAFETY LOCK] Base de datos no permitida para E2E: "${dbName}". El nombre debe terminar obligatoriamente en "_test".`,
    );
  }
}

assertSafeTestDatabaseUrl(process.env.DATABASE_URL);
