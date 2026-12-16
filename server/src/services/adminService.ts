import { pool } from '../db/pool.js';
import { appCache } from '../lib/cache.js';
import { serializeCsv } from '../lib/csv.js';
import {
  cleanWhitespace,
  containsNonDisplayPart,
  sanitizeVerificationStatus,
} from '../lib/validation.js';

export async function listCombosAdmin(search = '', limit = 50, offset = 0) {
  const q = cleanWhitespace(search).toLowerCase();
  const qLike = `%${q}%`;
  const { rows } = await pool.query(
    `
    SELECT
      uc.id,
      uc.combo_name,
      uc.combo_code,
      uc.description,
      uc.verification_status,
      uc.source,
      uc.created_at,
      uc.updated_at,
      COUNT(cc.id)::int AS model_count,
      COUNT(*) OVER()::int AS total_count
    FROM universal_combos uc
    LEFT JOIN combo_compatibility cc ON cc.combo_id = uc.id
    WHERE ($1 = '' OR LOWER(uc.combo_name) LIKE $2 OR LOWER(uc.combo_code) LIKE $2)
    GROUP BY uc.id
    ORDER BY uc.updated_at DESC, uc.id DESC
    LIMIT $3 OFFSET $4
    `,
    [q, qLike, Math.min(limit, 100), Math.max(offset, 0)],
  );
  return {
    items: rows,
    total: rows[0]?.total_count ?? 0,
  };
}

export async function createCombo(input: {
  comboName: string;
  comboCode: string;
  description?: string;
  verificationStatus?: string;
  source?: string;
}) {
  const comboName = cleanWhitespace(input.comboName);
  const comboCode = cleanWhitespace(input.comboCode || input.comboName);
  const description = cleanWhitespace(input.description || '');
  const source = cleanWhitespace(input.source || 'admin_manual');
  const status = sanitizeVerificationStatus(input.verificationStatus);

  if (!comboName || !comboCode) {
    throw new Error('Combo name and combo code are required.');
  }
  const forbidden = containsNonDisplayPart(`${comboName} ${comboCode} ${description}`);
  if (forbidden) {
    throw new Error(`Rejected non-display part keyword: "${forbidden}". Only universal display combos are permitted.`);
  }

  const dup = await pool.query(
    `SELECT id FROM universal_combos WHERE LOWER(TRIM(combo_code)) = LOWER($1)`,
    [comboCode],
  );
  if (dup.rows.length > 0) {
    throw new Error(`Duplicate combo code "${comboCode}" already exists.`);
  }

  const { rows } = await pool.query(
    `
    INSERT INTO universal_combos (combo_name, combo_code, description, verification_status, source)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING *
    `,
    [comboName, comboCode, description, status, source],
  );
  appCache.clear();
  return rows[0];
}

export async function updateCombo(
  id: number,
  input: {
    comboName?: string;
    comboCode?: string;
    description?: string;
    verificationStatus?: string;
    source?: string;
  },
) {
  const existing = await pool.query(`SELECT * FROM universal_combos WHERE id = $1`, [id]);
  if (existing.rows.length === 0) {
    throw new Error('Universal combo not found.');
  }
  const cur = existing.rows[0];
  const comboName = cleanWhitespace(input.comboName ?? cur.combo_name);
  const comboCode = cleanWhitespace(input.comboCode ?? cur.combo_code);
  const description = cleanWhitespace(input.description ?? cur.description);
  const source = cleanWhitespace(input.source ?? cur.source);
  const verificationStatus = input.verificationStatus
    ? sanitizeVerificationStatus(input.verificationStatus)
    : cur.verification_status;

  const forbidden = containsNonDisplayPart(`${comboName} ${comboCode} ${description}`);
  if (forbidden) {
    throw new Error(`Rejected non-display part keyword: "${forbidden}".`);
  }

  const { rows } = await pool.query(
    `
    UPDATE universal_combos
    SET combo_name = $1,
        combo_code = $2,
        description = $3,
        verification_status = $4,
        source = $5,
        updated_at = NOW()
    WHERE id = $6
    RETURNING *
    `,
    [comboName, comboCode, description, verificationStatus, source, id],
  );
  appCache.clear();
  return rows[0];
}

export async function deleteCombo(id: number) {
  const { rowCount } = await pool.query(`DELETE FROM universal_combos WHERE id = $1`, [id]);
  if (!rowCount) throw new Error('Universal combo not found.');
  appCache.clear();
}

export async function addCompatibleModelToCombo(
  comboId: number,
  input: {
    brandName: string;
    modelName: string;
    modelNumber?: string;
    aliases?: string;
    verificationStatus?: string;
    source?: string;
  },
) {
  const brandName = cleanWhitespace(input.brandName);
  const modelName = cleanWhitespace(input.modelName);
  const modelNumber = cleanWhitespace(input.modelNumber || '');
  const aliases = cleanWhitespace(input.aliases || '');
  const source = cleanWhitespace(input.source || 'admin_manual');
  const status = sanitizeVerificationStatus(input.verificationStatus);

  if (!brandName || !modelName) {
    throw new Error('Brand name and model name are required.');
  }
  const forbidden = containsNonDisplayPart(modelName);
  if (forbidden) {
    throw new Error(`Rejected non-display keyword: "${forbidden}".`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const comboCheck = await client.query(`SELECT id FROM universal_combos WHERE id = $1`, [comboId]);
    if (comboCheck.rows.length === 0) {
      throw new Error('Universal combo not found.');
    }

    const brandRes = await client.query<{ id: number }>(
      `
      INSERT INTO brands (brand_name) VALUES ($1)
      ON CONFLICT ((LOWER(TRIM(brand_name)))) DO UPDATE SET brand_name = EXCLUDED.brand_name
      RETURNING id
      `,
      [brandName],
    );
    const brandId = brandRes.rows[0].id;

    const modelRes = await client.query<{ id: number }>(
      `
      INSERT INTO mobile_models (brand_id, model_name, model_number, aliases)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (brand_id, (LOWER(TRIM(model_name)))) DO UPDATE SET
        model_number = CASE WHEN EXCLUDED.model_number <> '' THEN EXCLUDED.model_number ELSE mobile_models.model_number END,
        aliases = CASE WHEN EXCLUDED.aliases <> '' THEN EXCLUDED.aliases ELSE mobile_models.aliases END
      RETURNING id
      `,
      [brandId, modelName, modelNumber, aliases],
    );
    const modelId = modelRes.rows[0].id;

    const existingLink = await client.query(
      `SELECT id FROM combo_compatibility WHERE combo_id = $1 AND mobile_model_id = $2`,
      [comboId, modelId],
    );
    if (existingLink.rows.length > 0) {
      throw new Error(`"${brandName} ${modelName}" is already linked to this combo.`);
    }

    const linkRes = await client.query(
      `
      INSERT INTO combo_compatibility (combo_id, mobile_model_id, verification_status, source)
      VALUES ($1, $2, $3, $4)
      RETURNING *
      `,
      [comboId, modelId, status, source],
    );

    await client.query(`UPDATE universal_combos SET updated_at = NOW() WHERE id = $1`, [comboId]);
    await client.query('COMMIT');
    appCache.clear();
    return linkRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function removeCompatibilityRecord(compatibilityId: number) {
  const { rowCount } = await pool.query(`DELETE FROM combo_compatibility WHERE id = $1`, [
    compatibilityId,
  ]);
  if (!rowCount) throw new Error('Compatibility record not found.');
  appCache.clear();
}

export async function verifyComboOrCompatibility(
  target: 'combo' | 'compatibility',
  id: number,
  verificationStatus: 'verified' | 'unverified' | 'pending_correction',
) {
  if (target === 'combo') {
    const { rows } = await pool.query(
      `UPDATE universal_combos SET verification_status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [verificationStatus, id],
    );
    if (rows.length === 0) throw new Error('Combo not found.');
    // Keep compatibility links in sync when verifying/unverifying the parent combo
    await pool.query(
      `UPDATE combo_compatibility SET verification_status = $1 WHERE combo_id = $2`,
      [verificationStatus, id],
    );
    appCache.clear();
    return rows[0];
  } else {
    const { rows } = await pool.query(
      `UPDATE combo_compatibility SET verification_status = $1 WHERE id = $2 RETURNING *`,
      [verificationStatus, id],
    );
    if (rows.length === 0) throw new Error('Compatibility record not found.');
    appCache.clear();
    return rows[0];
  }
}

export async function listBrandsAdmin() {
  const { rows } = await pool.query(`
    SELECT
      b.id,
      b.brand_name,
      COUNT(DISTINCT mm.id)::int AS model_count,
      COUNT(DISTINCT cc.combo_id)::int AS combo_count
    FROM brands b
    LEFT JOIN mobile_models mm ON mm.brand_id = b.id
    LEFT JOIN combo_compatibility cc ON cc.mobile_model_id = mm.id
    GROUP BY b.id, b.brand_name
    ORDER BY b.brand_name ASC
  `);
  return rows;
}

export async function createBrand(brandNameRaw: string) {
  const brandName = cleanWhitespace(brandNameRaw);
  if (!brandName) throw new Error('Brand name is required.');
  const dup = await pool.query(
    `SELECT id FROM brands WHERE LOWER(TRIM(brand_name)) = LOWER($1)`,
    [brandName],
  );
  if (dup.rows.length > 0) throw new Error(`Brand "${brandName}" already exists.`);
  const { rows } = await pool.query(
    `INSERT INTO brands (brand_name) VALUES ($1) RETURNING *`,
    [brandName],
  );
  appCache.clear();
  return rows[0];
}

export async function renameBrand(id: number, brandNameRaw: string) {
  const brandName = cleanWhitespace(brandNameRaw);
  if (!brandName) throw new Error('Brand name is required.');
  const { rows } = await pool.query(
    `UPDATE brands SET brand_name = $1 WHERE id = $2 RETURNING *`,
    [brandName, id],
  );
  if (rows.length === 0) throw new Error('Brand not found.');
  appCache.clear();
  return rows[0];
}

export async function deleteBrand(id: number) {
  const { rows: used } = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM mobile_models WHERE brand_id = $1`,
    [id],
  );
  if ((used[0]?.cnt ?? 0) > 0) {
    throw new Error('Cannot delete a brand that still has linked mobile models.');
  }
  const { rowCount } = await pool.query(`DELETE FROM brands WHERE id = $1`, [id]);
  if (!rowCount) throw new Error('Brand not found.');
  appCache.clear();
}

export async function detectDuplicates() {
  const [nearCombos, nearModels, overlappingCombos] = await Promise.all([
    pool.query(`
      SELECT
        LOWER(REGEXP_REPLACE(combo_code, '[^a-zA-Z0-9]+', '', 'g')) AS compact_key,
        JSON_AGG(JSON_BUILD_OBJECT('id', id, 'comboName', combo_name, 'comboCode', combo_code, 'verificationStatus', verification_status)) AS entries,
        COUNT(*)::int AS count
      FROM universal_combos
      GROUP BY LOWER(REGEXP_REPLACE(combo_code, '[^a-zA-Z0-9]+', '', 'g'))
      HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC
      LIMIT 100
    `),
    pool.query(`
      SELECT
        b.brand_name,
        LOWER(REGEXP_REPLACE(mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) AS compact_key,
        JSON_AGG(JSON_BUILD_OBJECT('id', mm.id, 'modelName', mm.model_name, 'modelNumber', mm.model_number)) AS entries,
        COUNT(*)::int AS count
      FROM mobile_models mm
      JOIN brands b ON b.id = mm.brand_id
      GROUP BY b.brand_name, LOWER(REGEXP_REPLACE(mm.model_name, '[^a-zA-Z0-9]+', '', 'g'))
      HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC
      LIMIT 100
    `),
    pool.query(`
      WITH pair_counts AS (
        SELECT
          c1.combo_id AS combo_a_id,
          c2.combo_id AS combo_b_id,
          COUNT(*)::int AS shared_models
        FROM combo_compatibility c1
        JOIN combo_compatibility c2
          ON c1.mobile_model_id = c2.mobile_model_id
         AND c1.combo_id < c2.combo_id
        GROUP BY c1.combo_id, c2.combo_id
        HAVING COUNT(*) >= 3
        ORDER BY COUNT(*) DESC
        LIMIT 50
      )
      SELECT
        pc.shared_models,
        ua.id AS combo_a_id,
        ua.combo_name AS combo_a_name,
        ua.combo_code AS combo_a_code,
        (SELECT COUNT(*)::int FROM combo_compatibility WHERE combo_id = ua.id) AS combo_a_models,
        ub.id AS combo_b_id,
        ub.combo_name AS combo_b_name,
        ub.combo_code AS combo_b_code,
        (SELECT COUNT(*)::int FROM combo_compatibility WHERE combo_id = ub.id) AS combo_b_models
      FROM pair_counts pc
      JOIN universal_combos ua ON ua.id = pc.combo_a_id
      JOIN universal_combos ub ON ub.id = pc.combo_b_id
      ORDER BY pc.shared_models DESC
    `),
  ]);

  return {
    duplicateCombos: nearCombos.rows,
    duplicateModels: nearModels.rows,
    overlappingCombos: overlappingCombos.rows,
  };
}

export async function mergeCombos(sourceComboId: number, targetComboId: number) {
  if (sourceComboId === targetComboId) {
    throw new Error('Source and target combo must be different.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const check = await client.query<{ id: number; combo_name: string }>(
      `SELECT id, combo_name FROM universal_combos WHERE id = ANY($1::int[])`,
      [[sourceComboId, targetComboId]],
    );
    if (check.rows.length !== 2) {
      throw new Error('Both source and target universal combos must exist.');
    }

    const inserted = await client.query(
      `
      INSERT INTO combo_compatibility (combo_id, mobile_model_id, verification_status, source)
      SELECT $1, mobile_model_id, verification_status, source
      FROM combo_compatibility
      WHERE combo_id = $2
      ON CONFLICT (combo_id, mobile_model_id) DO NOTHING
      `,
      [targetComboId, sourceComboId],
    );

    await client.query(
      `UPDATE pending_corrections SET combo_id = $1 WHERE combo_id = $2`,
      [targetComboId, sourceComboId],
    );
    await client.query(`DELETE FROM universal_combos WHERE id = $1`, [sourceComboId]);
    await client.query(`UPDATE universal_combos SET updated_at = NOW() WHERE id = $1`, [
      targetComboId,
    ]);
    await client.query('COMMIT');
    appCache.clear();
    return {
      sourceComboId,
      targetComboId,
      movedLinks: inserted.rowCount ?? 0,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function createPendingCorrection(input: {
  comboId?: number | null;
  mobileModelId?: number | null;
  correctionType: 'add_model' | 'remove_model' | 'verify_record' | 'edit_combo' | 'report_duplicate' | 'other';
  proposedData?: Record<string, unknown>;
  notes?: string;
}) {
  const { rows } = await pool.query(
    `
    INSERT INTO pending_corrections (combo_id, mobile_model_id, correction_type, proposed_data, notes)
    VALUES ($1, $2, $3, $4::jsonb, $5)
    RETURNING *
    `,
    [
      input.comboId ?? null,
      input.mobileModelId ?? null,
      input.correctionType,
      JSON.stringify(input.proposedData ?? {}),
      cleanWhitespace(input.notes || ''),
    ],
  );
  return rows[0];
}

export async function listPendingCorrections(status = 'pending') {
  const { rows } = await pool.query(
    `
    SELECT
      pc.*,
      uc.combo_name,
      uc.combo_code,
      mm.model_name
    FROM pending_corrections pc
    LEFT JOIN universal_combos uc ON uc.id = pc.combo_id
    LEFT JOIN mobile_models mm ON mm.id = pc.mobile_model_id
    WHERE ($1 = 'all' OR pc.status = $1)
    ORDER BY pc.created_at DESC
    LIMIT 150
    `,
    [status],
  );
  return rows;
}

export async function resolvePendingCorrection(id: number, status: 'approved' | 'rejected') {
  const { rows } = await pool.query(
    `
    UPDATE pending_corrections
    SET status = $1, reviewed_at = NOW()
    WHERE id = $2
    RETURNING *
    `,
    [status, id],
  );
  if (rows.length === 0) throw new Error('Correction record not found.');
  return rows[0];
}

export async function exportDatabase(format: 'json' | 'csv') {
  const [combos, models, compatibility, sources] = await Promise.all([
    pool.query(`SELECT id, combo_name, combo_code, description, verification_status, source, created_at, updated_at FROM universal_combos ORDER BY combo_name ASC`),
    pool.query(`
      SELECT mm.id, b.brand_name, mm.model_name, mm.model_number, mm.aliases
      FROM mobile_models mm
      JOIN brands b ON b.id = mm.brand_id
      ORDER BY b.brand_name ASC, mm.model_name ASC
    `),
    pool.query(`
      SELECT cc.id, uc.combo_code, uc.combo_name, b.brand_name, mm.model_name, cc.verification_status, cc.source
      FROM combo_compatibility cc
      JOIN universal_combos uc ON uc.id = cc.combo_id
      JOIN mobile_models mm ON mm.id = cc.mobile_model_id
      JOIN brands b ON b.id = mm.brand_id
      ORDER BY uc.combo_code ASC, b.brand_name ASC, mm.model_name ASC
    `),
    pool.query(`SELECT source_id, source_name, source_url, access_status, permission_notes, retrieved_at, records_extracted FROM data_sources ORDER BY id ASC`),
  ]);

  if (format === 'csv') {
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: 'universal_combo_compatibility_export.csv',
      body: serializeCsv(
        ['combo_code', 'combo_name', 'brand_name', 'model_name', 'verification_status', 'source'],
        compatibility.rows,
      ),
    };
  }

  return {
    contentType: 'application/json; charset=utf-8',
    filename: 'universal_combo_database_export.json',
    body: JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        counts: {
          universal_combos: combos.rows.length,
          mobile_models: models.rows.length,
          combo_compatibility: compatibility.rows.length,
          data_sources: sources.rows.length,
        },
        data_sources: sources.rows,
        universal_combos: combos.rows,
        mobile_models: models.rows,
        combo_compatibility: compatibility.rows,
      },
      null,
      2,
    ),
  };
}
