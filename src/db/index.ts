import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function buildPoolConfig() {
  const sqlHost = process.env['SQL_HOST']?.trim();
  if (sqlHost) {
    const isUnixSocket = sqlHost.startsWith('/');
    const portEnv = process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined;
    const useSsl = process.env['SQL_SSL'] === 'true';
    return {
      host: sqlHost,
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ...(portEnv ? { port: portEnv } : {}),
      ...(!isUnixSocket && useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      max: 10,
      connectionTimeoutMillis: 15000,
    };
  }

  // Fallback for Vercel / external Postgres environments providing POSTGRES_URL
  const postgresUrl = process.env['POSTGRES_URL']?.trim();
  if (postgresUrl) {
    const parsed = new URL(postgresUrl);
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 5432,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, ''),
      ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
      max: 10,
      connectionTimeoutMillis: 15000,
    };
  }

  return {
    host: process.env['SQL_HOST'],
    user: process.env['SQL_USER'],
    password: process.env['SQL_PASSWORD'],
    database: process.env['SQL_DB_NAME'],
    max: 10,
    connectionTimeoutMillis: 15000,
  };
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    (process.env['SQL_HOST']?.trim() &&
      process.env['SQL_USER']?.trim() &&
      process.env['SQL_DB_NAME']?.trim()) ||
      process.env['POSTGRES_URL']?.trim(),
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
