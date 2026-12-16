import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { initSchema } from '../db/init.js';
import { pool } from '../db/pool.js';
import { importFromDataDirectory } from '../services/importService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function main() {
  const args = process.argv.slice(2);
  const ifEmptyOnly = args.includes('--if-empty');
  const dirArg = args.find((a) => !a.startsWith('--'));
  const dataDir = dirArg ? path.resolve(dirArg) : path.resolve(__dirname, '../../../data');

  console.log(`Initializing PostgreSQL schema...`);
  await initSchema();

  if (ifEmptyOnly) {
    const existing = await pool.query('SELECT 1 FROM universal_combos LIMIT 1');
    if (existing.rowCount && existing.rowCount > 0) {
      console.log('Database already contains universal combos; skipping CSV import.');
      return;
    }
  }

  console.log(`Validating and importing CSV datasets from: ${dataDir}`);
  const report = await importFromDataDirectory(dataDir);

  console.log('\n=== POSTGRESQL CSV IMPORT REPORT ===');
  console.log(JSON.stringify(report.summary, null, 2));
  console.log(`Duration: ${report.durationMs}ms`);
  console.log(`Report saved to: ${path.join(dataDir, 'import_report.json')}`);

  if (report.errors.length > 0) {
    console.log(`\nFirst 10 validation/rejected entries:`);
    for (const err of report.errors.slice(0, 10)) {
      console.log(`  [${err.file} row ${err.row}] ${err.reason}`);
    }
  }
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error('CSV Import failed:', err);
    await pool.end();
    process.exit(1);
  });
