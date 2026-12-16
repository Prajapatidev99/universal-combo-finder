import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from '../db/pool.js';
import { appCache } from '../lib/cache.js';
import { parseCsv } from '../lib/csv.js';
import {
  cleanWhitespace,
  containsNonDisplayPart,
  sanitizeVerificationStatus,
} from '../lib/validation.js';

export interface ImportErrorDetail {
  file: string;
  row: number;
  reason: string;
  raw?: Record<string, unknown>;
}

export interface ImportReport {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  summary: {
    combosInserted: number;
    combosUpdated: number;
    combosDuplicateSkipped: number;
    modelsInserted: number;
    modelsDuplicateMerged: number;
    linksInserted: number;
    linksDuplicateSkipped: number;
    sourcesUpserted: number;
    rejectedNonDisplay: number;
    errorsCount: number;
  };
  duplicatesDetected: Array<{
    entity: 'combo' | 'mobile_model' | 'compatibility';
    key: string;
    detail: string;
  }>;
  errors: ImportErrorDetail[];
}

export interface StructuredImportPayload {
  combos?: Array<{
    combo_name: string;
    combo_code: string;
    description?: string;
    verification_status?: string;
    source?: string;
  }>;
  models?: Array<{
    brand_name: string;
    model_name: string;
    model_number?: string;
    aliases?: string;
  }>;
  compatibility?: Array<{
    combo_code: string;
    brand_name: string;
    model_name: string;
    verification_status?: string;
    source?: string;
  }>;
  sources?: Array<{
    source_id: string;
    source_name: string;
    source_url: string;
    access_status: string;
    permission_notes?: string;
    retrieved_at?: string;
    records_extracted?: number | string;
  }>;
}

const CHUNK_SIZE = 500;

export async function importStructuredData(payload: StructuredImportPayload): Promise<ImportReport> {
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();

  const report: ImportReport = {
    startedAt,
    finishedAt: '',
    durationMs: 0,
    summary: {
      combosInserted: 0,
      combosUpdated: 0,
      combosDuplicateSkipped: 0,
      modelsInserted: 0,
      modelsDuplicateMerged: 0,
      linksInserted: 0,
      linksDuplicateSkipped: 0,
      sourcesUpserted: 0,
      rejectedNonDisplay: 0,
      errorsCount: 0,
    },
    duplicatesDetected: [],
    errors: [],
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Upsert data sources (if provided)
    for (let i = 0; i < (payload.sources?.length ?? 0); i++) {
      const s = payload.sources![i];
      const sourceId = cleanWhitespace(s.source_id);
      const sourceName = cleanWhitespace(s.source_name);
      const sourceUrl = cleanWhitespace(s.source_url);
      if (!sourceId || !sourceName || !sourceUrl) {
        report.errors.push({
          file: 'data_sources.csv',
          row: i + 2,
          reason: 'Missing required source_id, source_name, or source_url',
          raw: s as unknown as Record<string, unknown>,
        });
        continue;
      }
      await client.query(
        `
        INSERT INTO data_sources (source_id, source_name, source_url, access_status, permission_notes, retrieved_at, records_extracted)
        VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()), $7)
        ON CONFLICT (source_id) DO UPDATE SET
          source_name = EXCLUDED.source_name,
          source_url = EXCLUDED.source_url,
          access_status = EXCLUDED.access_status,
          permission_notes = EXCLUDED.permission_notes,
          retrieved_at = EXCLUDED.retrieved_at,
          records_extracted = EXCLUDED.records_extracted
        `,
        [
          sourceId,
          sourceName,
          sourceUrl,
          cleanWhitespace(s.access_status || 'imported_public'),
          cleanWhitespace(s.permission_notes || ''),
          s.retrieved_at ? s.retrieved_at : null,
          Number(s.records_extracted) || 0,
        ],
      );
      report.summary.sourcesUpserted++;
    }

    // Load existing combos and models into fast maps to detect duplicates accurately
    const existingCombosRes = await client.query<{ id: number; combo_code: string }>(
      `SELECT id, combo_code FROM universal_combos`,
    );
    const comboIdByCodeLower = new Map<string, number>();
    for (const r of existingCombosRes.rows) {
      comboIdByCodeLower.set(r.combo_code.trim().toLowerCase(), r.id);
    }

    // 2. Validate & Import Universal Combos
    const seenBatchCombos = new Set<string>();
    const validCombos: Array<{
      combo_name: string;
      combo_code: string;
      description: string;
      verification_status: 'verified' | 'unverified' | 'pending_correction';
      source: string;
    }> = [];

    for (let i = 0; i < (payload.combos?.length ?? 0); i++) {
      const c = payload.combos![i];
      const comboName = cleanWhitespace(c.combo_name);
      const comboCode = cleanWhitespace(c.combo_code || c.combo_name);
      if (!comboName || !comboCode) {
        report.errors.push({
          file: 'universal_combos.csv',
          row: i + 2,
          reason: 'Missing combo_name or combo_code',
          raw: c as unknown as Record<string, unknown>,
        });
        continue;
      }

      const forbiddenKw = containsNonDisplayPart(`${comboName} ${comboCode} ${c.description || ''}`);
      if (forbiddenKw) {
        report.summary.rejectedNonDisplay++;
        report.errors.push({
          file: 'universal_combos.csv',
          row: i + 2,
          reason: `Rejected non-display part keyword: "${forbiddenKw}"`,
          raw: c as unknown as Record<string, unknown>,
        });
        continue;
      }

      const key = comboCode.toLowerCase();
      if (seenBatchCombos.has(key)) {
        report.summary.combosDuplicateSkipped++;
        if (report.duplicatesDetected.length < 250) {
          report.duplicatesDetected.push({
            entity: 'combo',
            key: comboCode,
            detail: `Duplicate combo_code in batch (row ${i + 2})`,
          });
        }
        continue;
      }
      seenBatchCombos.add(key);

      validCombos.push({
        combo_name: comboName,
        combo_code: comboCode,
        description: cleanWhitespace(c.description || ''),
        verification_status: sanitizeVerificationStatus(c.verification_status),
        source: cleanWhitespace(c.source || 'csv_import'),
      });
    }

    for (let start = 0; start < validCombos.length; start += CHUNK_SIZE) {
      const chunk = validCombos.slice(start, start + CHUNK_SIZE);
      const res = await client.query<{ id: number; combo_code: string }>(
        `
        INSERT INTO universal_combos (combo_name, combo_code, description, verification_status, source)
        SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
        ON CONFLICT ((LOWER(TRIM(combo_code)))) DO UPDATE SET
          combo_name = EXCLUDED.combo_name,
          description = CASE WHEN EXCLUDED.description <> '' THEN EXCLUDED.description ELSE universal_combos.description END,
          verification_status = CASE
            WHEN universal_combos.verification_status = 'verified' THEN 'verified'
            ELSE EXCLUDED.verification_status
          END,
          source = CASE WHEN EXCLUDED.source <> '' THEN EXCLUDED.source ELSE universal_combos.source END,
          updated_at = NOW()
        RETURNING id, combo_code
        `,
        [
          chunk.map((c) => c.combo_name),
          chunk.map((c) => c.combo_code),
          chunk.map((c) => c.description),
          chunk.map((c) => c.verification_status),
          chunk.map((c) => c.source),
        ],
      );
      for (const row of res.rows) {
        const key = row.combo_code.trim().toLowerCase();
        if (comboIdByCodeLower.has(key)) {
          report.summary.combosUpdated++;
          report.summary.combosDuplicateSkipped++;
        } else {
          report.summary.combosInserted++;
        }
        comboIdByCodeLower.set(key, row.id);
      }
    }

    // 3. Ensure Brands & Import Mobile Models (batched via UNNEST for fast cloud DB imports)
    const existingBrandsRes = await client.query<{ id: number; brand_name: string }>(
      `SELECT id, brand_name FROM brands`,
    );
    const brandIdByLower = new Map<string, number>();
    for (const b of existingBrandsRes.rows) {
      brandIdByLower.set(b.brand_name.trim().toLowerCase(), b.id);
    }

    const ensureBrandsBatch = async (names: string[]) => {
      const missing = new Map<string, string>();
      for (const raw of names) {
        const clean = cleanWhitespace(raw) || 'Other';
        const key = clean.toLowerCase();
        if (!brandIdByLower.has(key) && !missing.has(key)) {
          missing.set(key, clean);
        }
      }
      if (missing.size === 0) return;
      const inserted = await client.query<{ id: number; brand_name: string }>(
        `INSERT INTO brands (brand_name)
         SELECT * FROM UNNEST($1::text[])
         ON CONFLICT ((LOWER(TRIM(brand_name)))) DO UPDATE SET brand_name = EXCLUDED.brand_name
         RETURNING id, brand_name`,
        [Array.from(missing.values())],
      );
      for (const row of inserted.rows) {
        brandIdByLower.set(row.brand_name.trim().toLowerCase(), row.id);
      }
    };

    await ensureBrandsBatch([
      ...(payload.models ?? []).map((m) => m.brand_name),
      ...(payload.compatibility ?? []).map((l) => l.brand_name),
    ]);

    const existingModelsRes = await client.query<{
      id: number;
      brand_id: number;
      model_name: string;
    }>(`SELECT id, brand_id, model_name FROM mobile_models`);
    const modelIdByKey = new Map<string, number>();
    for (const m of existingModelsRes.rows) {
      modelIdByKey.set(`${m.brand_id}::${m.model_name.trim().toLowerCase()}`, m.id);
    }

    const seenBatchModels = new Set<string>();
    const validModels: Array<{
      brand_id: number;
      model_name: string;
      model_number: string;
      aliases: string;
    }> = [];

    for (let i = 0; i < (payload.models?.length ?? 0); i++) {
      const m = payload.models![i];
      const brandName = cleanWhitespace(m.brand_name);
      const modelName = cleanWhitespace(m.model_name);
      if (!brandName || !modelName) {
        report.errors.push({
          file: 'mobile_models.csv',
          row: i + 2,
          reason: 'Missing brand_name or model_name',
          raw: m as unknown as Record<string, unknown>,
        });
        continue;
      }

      const forbiddenKw = containsNonDisplayPart(modelName);
      if (forbiddenKw) {
        report.summary.rejectedNonDisplay++;
        report.errors.push({
          file: 'mobile_models.csv',
          row: i + 2,
          reason: `Rejected non-display part keyword in model: "${forbiddenKw}"`,
          raw: m as unknown as Record<string, unknown>,
        });
        continue;
      }

      const brandId = brandIdByLower.get(brandName.toLowerCase())!;
      const key = `${brandId}::${modelName.toLowerCase()}`;
      if (seenBatchModels.has(key)) {
        report.summary.modelsDuplicateMerged++;
        if (report.duplicatesDetected.length < 250) {
          report.duplicatesDetected.push({
            entity: 'mobile_model',
            key: `${brandName} ${modelName}`,
            detail: `Duplicate mobile model in batch (row ${i + 2})`,
          });
        }
        continue;
      }
      seenBatchModels.add(key);

      validModels.push({
        brand_id: brandId,
        model_name: modelName,
        model_number: cleanWhitespace(m.model_number || ''),
        aliases: cleanWhitespace(m.aliases || ''),
      });
    }

    for (let start = 0; start < validModels.length; start += CHUNK_SIZE) {
      const chunk = validModels.slice(start, start + CHUNK_SIZE);
      const res = await client.query<{ id: number; brand_id: number; model_name: string }>(
        `
        INSERT INTO mobile_models (brand_id, model_name, model_number, aliases)
        SELECT * FROM UNNEST($1::int[], $2::text[], $3::text[], $4::text[])
        ON CONFLICT (brand_id, (LOWER(TRIM(model_name)))) DO UPDATE SET
          model_number = CASE WHEN EXCLUDED.model_number <> '' THEN EXCLUDED.model_number ELSE mobile_models.model_number END,
          aliases = CASE WHEN EXCLUDED.aliases <> '' THEN EXCLUDED.aliases ELSE mobile_models.aliases END
        RETURNING id, brand_id, model_name
        `,
        [
          chunk.map((m) => m.brand_id),
          chunk.map((m) => m.model_name),
          chunk.map((m) => m.model_number),
          chunk.map((m) => m.aliases),
        ],
      );
      for (const row of res.rows) {
        const key = `${row.brand_id}::${row.model_name.trim().toLowerCase()}`;
        if (modelIdByKey.has(key)) {
          report.summary.modelsDuplicateMerged++;
        } else {
          report.summary.modelsInserted++;
        }
        modelIdByKey.set(key, row.id);
      }
    }

    // 4. Import Compatibility Links (batched via UNNEST)
    const existingLinksRes = await client.query<{ combo_id: number; mobile_model_id: number }>(
      `SELECT combo_id, mobile_model_id FROM combo_compatibility`,
    );
    const existingLinkPairs = new Set<string>(
      existingLinksRes.rows.map((r) => `${r.combo_id}:${r.mobile_model_id}`),
    );

    // Pre-create any models referenced by compatibility rows that weren't in payload.models
    const missingCompatModels = new Map<string, { brand_id: number; model_name: string }>();
    const validatedLinkRows: Array<{
      rowIdx: number;
      comboId: number;
      comboCode: string;
      brandName: string;
      modelName: string;
      mKey: string;
      verificationStatus: 'verified' | 'unverified' | 'pending_correction';
      source: string;
    }> = [];

    for (let i = 0; i < (payload.compatibility?.length ?? 0); i++) {
      const link = payload.compatibility![i];
      const comboCode = cleanWhitespace(link.combo_code);
      const brandName = cleanWhitespace(link.brand_name);
      const modelName = cleanWhitespace(link.model_name);

      if (!comboCode || !brandName || !modelName) {
        report.errors.push({
          file: 'combo_compatibility.csv',
          row: i + 2,
          reason: 'Missing combo_code, brand_name, or model_name',
          raw: link as unknown as Record<string, unknown>,
        });
        continue;
      }

      const comboId = comboIdByCodeLower.get(comboCode.toLowerCase());
      if (!comboId) {
        report.errors.push({
          file: 'combo_compatibility.csv',
          row: i + 2,
          reason: `Referenced combo_code "${comboCode}" does not exist`,
          raw: link as unknown as Record<string, unknown>,
        });
        continue;
      }

      const brandId = brandIdByLower.get(brandName.toLowerCase())!;
      const mKey = `${brandId}::${modelName.toLowerCase()}`;
      if (!modelIdByKey.has(mKey) && !missingCompatModels.has(mKey)) {
        missingCompatModels.set(mKey, { brand_id: brandId, model_name: modelName });
      }

      validatedLinkRows.push({
        rowIdx: i,
        comboId,
        comboCode,
        brandName,
        modelName,
        mKey,
        verificationStatus: sanitizeVerificationStatus(link.verification_status),
        source: cleanWhitespace(link.source || 'csv_import'),
      });
    }

    const missingModelsArr = Array.from(missingCompatModels.values());
    for (let start = 0; start < missingModelsArr.length; start += CHUNK_SIZE) {
      const chunk = missingModelsArr.slice(start, start + CHUNK_SIZE);
      const res = await client.query<{ id: number; brand_id: number; model_name: string }>(
        `
        INSERT INTO mobile_models (brand_id, model_name, model_number, aliases)
        SELECT b, m, '', '' FROM UNNEST($1::int[], $2::text[]) AS t(b, m)
        ON CONFLICT (brand_id, (LOWER(TRIM(model_name)))) DO UPDATE SET model_name = EXCLUDED.model_name
        RETURNING id, brand_id, model_name
        `,
        [chunk.map((x) => x.brand_id), chunk.map((x) => x.model_name)],
      );
      for (const row of res.rows) {
        const key = `${row.brand_id}::${row.model_name.trim().toLowerCase()}`;
        if (!modelIdByKey.has(key)) report.summary.modelsInserted++;
        modelIdByKey.set(key, row.id);
      }
    }

    const seenBatchLinks = new Set<string>();
    const validLinks: Array<{
      combo_id: number;
      mobile_model_id: number;
      verification_status: string;
      source: string;
    }> = [];

    for (const item of validatedLinkRows) {
      const modelId = modelIdByKey.get(item.mKey)!;
      const pairKey = `${item.comboId}:${modelId}`;
      if (seenBatchLinks.has(pairKey) || existingLinkPairs.has(pairKey)) {
        report.summary.linksDuplicateSkipped++;
        if (report.duplicatesDetected.length < 250) {
          report.duplicatesDetected.push({
            entity: 'compatibility',
            key: `${item.comboCode} -> ${item.brandName} ${item.modelName}`,
            detail: seenBatchLinks.has(pairKey)
              ? `Duplicate compatibility link in batch (row ${item.rowIdx + 2})`
              : `Compatibility link already exists in database`,
          });
        }
        continue;
      }
      seenBatchLinks.add(pairKey);
      validLinks.push({
        combo_id: item.comboId,
        mobile_model_id: modelId,
        verification_status: item.verificationStatus,
        source: item.source,
      });
    }

    for (let start = 0; start < validLinks.length; start += CHUNK_SIZE) {
      const chunk = validLinks.slice(start, start + CHUNK_SIZE);
      await client.query(
        `
        INSERT INTO combo_compatibility (combo_id, mobile_model_id, verification_status, source)
        SELECT * FROM UNNEST($1::int[], $2::int[], $3::text[], $4::text[])
        ON CONFLICT (combo_id, mobile_model_id) DO NOTHING
        `,
        [
          chunk.map((l) => l.combo_id),
          chunk.map((l) => l.mobile_model_id),
          chunk.map((l) => l.verification_status),
          chunk.map((l) => l.source),
        ],
      );
      for (const l of chunk) {
        existingLinkPairs.add(`${l.combo_id}:${l.mobile_model_id}`);
      }
      report.summary.linksInserted += chunk.length;
    }

    await client.query('COMMIT');
    appCache.clear();
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const finishedAtMs = Date.now();
  report.finishedAt = new Date(finishedAtMs).toISOString();
  report.durationMs = finishedAtMs - startedAtMs;
  report.summary.errorsCount = report.errors.length;
  return report;
}

export async function importFromDataDirectory(dataDir: string): Promise<ImportReport> {
  const readOptionalCsv = async (filename: string) => {
    const filePath = path.join(dataDir, filename);
    try {
      const content = await fs.readFile(filePath, 'utf8');
      return parseCsv(content);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { headers: [], rows: [] };
      }
      throw err;
    }
  };

  const sourcesCsv = await readOptionalCsv('data_sources.csv');
  const combosCsv = await readOptionalCsv('universal_combos.csv');
  const modelsCsv = await readOptionalCsv('mobile_models.csv');
  const compatCsv = await readOptionalCsv('combo_compatibility.csv');

  if (combosCsv.rows.length === 0) {
    throw new Error(`No records found in ${path.join(dataDir, 'universal_combos.csv')}`);
  }

  const report = await importStructuredData({
    sources: sourcesCsv.rows as unknown as StructuredImportPayload['sources'],
    combos: combosCsv.rows as unknown as StructuredImportPayload['combos'],
    models: modelsCsv.rows as unknown as StructuredImportPayload['models'],
    compatibility: compatCsv.rows as unknown as StructuredImportPayload['compatibility'],
  });

  await fs.writeFile(
    path.join(dataDir, 'import_report.json'),
    JSON.stringify(report, null, 2),
    'utf8',
  );

  return report;
}

/** Parses a flat CSV (combo_name,combo_code,brand_name,model_name,model_number,verification_status,source) from Admin UI */
export function parseFlatOrSingleCsv(
  kind: 'combos' | 'models' | 'compatibility' | 'flat',
  csvText: string,
): StructuredImportPayload {
  const { headers, rows } = parseCsv(csvText);
  if (headers.length === 0 || rows.length === 0) {
    throw new Error('CSV file is empty or missing headers.');
  }

  if (kind === 'combos') {
    return { combos: rows as unknown as StructuredImportPayload['combos'] };
  }
  if (kind === 'models') {
    return { models: rows as unknown as StructuredImportPayload['models'] };
  }
  if (kind === 'compatibility') {
    return { compatibility: rows as unknown as StructuredImportPayload['compatibility'] };
  }

  // Flat mode: single CSV with combo + mobile model columns
  const combosMap = new Map<string, NonNullable<StructuredImportPayload['combos']>[number]>();
  const modelsMap = new Map<string, NonNullable<StructuredImportPayload['models']>[number]>();
  const compatList: NonNullable<StructuredImportPayload['compatibility']> = [];

  for (const r of rows) {
    const comboCode = cleanWhitespace(r.combo_code || r.combo_name || '');
    const comboName = cleanWhitespace(r.combo_name || r.combo_code || '');
    const brandName = cleanWhitespace(r.brand_name || 'Other');
    const modelName = cleanWhitespace(r.model_name || '');

    if (comboCode) {
      if (!combosMap.has(comboCode.toLowerCase())) {
        combosMap.set(comboCode.toLowerCase(), {
          combo_name: comboName,
          combo_code: comboCode,
          description: r.description || '',
          verification_status: r.verification_status || 'unverified',
          source: r.source || 'admin_csv_import',
        });
      }
    }
    if (modelName) {
      const mKey = `${brandName.toLowerCase()}::${modelName.toLowerCase()}`;
      if (!modelsMap.has(mKey)) {
        modelsMap.set(mKey, {
          brand_name: brandName,
          model_name: modelName,
          model_number: r.model_number || '',
          aliases: r.aliases || '',
        });
      }
      if (comboCode) {
        compatList.push({
          combo_code: comboCode,
          brand_name: brandName,
          model_name: modelName,
          verification_status: r.verification_status || 'unverified',
          source: r.source || 'admin_csv_import',
        });
      }
    }
  }

  return {
    combos: [...combosMap.values()],
    models: [...modelsMap.values()],
    compatibility: compatList,
  };
}
