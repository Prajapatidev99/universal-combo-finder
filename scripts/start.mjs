import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadServerEnv() {
  const envPath = path.join(rootDir, 'server', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

function isPortOpen(host, port, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

function runNodeScript(scriptPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: path.join(rootDir, 'server'),
      stdio: 'inherit',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${scriptPath} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

async function main() {
  loadServerEnv();

  const dbUrlStr =
    process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/universal_combo';
  let host = '127.0.0.1';
  let port = 5432;
  try {
    const parsed = new URL(dbUrlStr);
    host = parsed.hostname || '127.0.0.1';
    port = Number(parsed.port || 5432);
  } catch {
    // Use defaults
  }

  let localPg = null;
  const reachable = await isPortOpen(host, port);
  if (!reachable && (host === '127.0.0.1' || host === 'localhost' || host === '::1')) {
    console.log(`PostgreSQL not detected on ${host}:${port} — starting local PostgreSQL...`);
    const { startEmbeddedPostgres } = await import('./run_local_postgres.mjs');
    localPg = await startEmbeddedPostgres();
    console.log('Local PostgreSQL is ready.');

    // Auto-seed schema & CSVs if database is empty
    try {
      const { default: pg } = await import('../server/node_modules/pg/esm/index.mjs');
      const pool = new pg.Pool({ connectionString: dbUrlStr });
      let needsImport = false;
      try {
        const res = await pool.query('SELECT COUNT(*)::int AS cnt FROM universal_combos');
        needsImport = (res.rows[0]?.cnt ?? 0) === 0;
      } catch {
        needsImport = true;
      }
      await pool.end();
      if (needsImport) {
        console.log('Empty database detected — importing CSV datasets...');
        await runNodeScript(path.join(rootDir, 'server', 'dist', 'scripts', 'importCsv.js'));
      }
    } catch (err) {
      console.warn('Auto-seed check skipped:', err instanceof Error ? err.message : err);
    }
  }

  const serverChild = spawn(process.execPath, [path.join(rootDir, 'server', 'dist', 'index.js')], {
    cwd: path.join(rootDir, 'server'),
    stdio: 'inherit',
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    serverChild.kill(signal);
    if (localPg) {
      console.log('Stopping local PostgreSQL...');
      await localPg.stop().catch(() => {});
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  serverChild.on('exit', async (code) => {
    if (localPg && !shuttingDown) {
      await localPg.stop().catch(() => {});
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});
