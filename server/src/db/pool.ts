import pg from 'pg';
import '../lib/env.js';

const { Pool } = pg;

const connectionString =
  process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/universal_combo';

const useSsl =
  process.env.PG_SSL === 'true' ||
  process.env.PG_SSL === 'require' ||
  /sslmode=(require|verify-full|verify-ca)/i.test(connectionString);

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 20),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  ...(useSsl
    ? {
        ssl: {
          rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
        },
      }
    : {}),
});

pool.on('error', (err) => {
  console.error('[pg] Unexpected idle client error:', err.message);
});

export async function checkDatabaseHealth(): Promise<{ ok: boolean; error?: string }> {
  try {
    await pool.query('SELECT 1');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Database connection failed' };
  }
}
