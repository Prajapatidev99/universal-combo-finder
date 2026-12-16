import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../.local-pgdata');

export function cleanStalePidFile(dir) {
  const pidPath = path.join(dir, 'postmaster.pid');
  if (!fs.existsSync(pidPath)) return;
  try {
    const firstLine = fs.readFileSync(pidPath, 'utf8').split(/\r?\n/)[0]?.trim();
    const pid = Number(firstLine);
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        return; // Process is genuinely running
      } catch {
        // Process is gone -> stale lock file
      }
    }
    fs.unlinkSync(pidPath);
    console.log(`Removed stale PostgreSQL lock file (PID ${firstLine}).`);
  } catch {
    // Ignore errors
  }
}

export async function startEmbeddedPostgres() {
  cleanStalePidFile(dataDir);
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'postgres',
    port: Number(process.env.PGPORT || 5432),
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
  });

  try {
    await pg.initialise();
  } catch {
    // Already initialised when persistent: true
  }
  await pg.start();

  try {
    await pg.createDatabase('universal_combo');
    console.log('Created database: universal_combo');
  } catch {
    // Database already exists
  }

  return pg;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  startEmbeddedPostgres()
    .then((pg) => {
      console.log('Local PostgreSQL running on postgres://postgres:postgres@127.0.0.1:5432/universal_combo');
      const shutdown = async () => {
        console.log('\nStopping local PostgreSQL...');
        await pg.stop();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start local PostgreSQL:', err);
      process.exit(1);
    });
}
