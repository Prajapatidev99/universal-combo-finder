import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function initSchema(): Promise<void> {
  const candidates = [
    path.resolve(__dirname, 'schema.sql'),
    path.resolve(__dirname, '../../src/db/schema.sql'),
  ];
  let sql = '';
  for (const candidate of candidates) {
    try {
      sql = await fs.readFile(candidate, 'utf8');
      break;
    } catch {
      // try next candidate
    }
  }
  if (!sql) {
    throw new Error('Could not locate schema.sql');
  }
  await pool.query(sql);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  initSchema()
    .then(async () => {
      console.log('PostgreSQL schema initialized successfully.');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Failed to initialize PostgreSQL schema:', err);
      await pool.end();
      process.exit(1);
    });
}
