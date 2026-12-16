import { pool } from '../db/pool.js';
import { appCache } from '../lib/cache.js';
import { compactAlnum, FEATURED_BRANDS, validateSearchQuery } from '../lib/validation.js';

export type SearchMode = 'auto' | 'mobile' | 'combo';

export interface CompatibleModelItem {
  compatibilityId: number;
  mobileModelId: number;
  brandName: string;
  modelName: string;
  modelNumber: string;
  aliases: string;
  verificationStatus: 'verified' | 'unverified' | 'pending_correction';
  source: string;
}

export interface ComboResult {
  id: number;
  comboName: string;
  comboCode: string;
  description: string;
  verificationStatus: 'verified' | 'unverified' | 'pending_correction';
  source: string;
  totalCompatibleModels: number;
  compatibleModels: CompatibleModelItem[];
  matchedModels?: string[];
  matchType: 'mobile' | 'combo' | 'both';
  score: number;
}

export interface MobileToComboMatch {
  mobileModelId: number;
  brandName: string;
  modelName: string;
  modelNumber: string;
  aliases: string;
  combos: Array<{
    id: number;
    comboName: string;
    comboCode: string;
    description: string;
    verificationStatus: 'verified' | 'unverified' | 'pending_correction';
    linkVerificationStatus: 'verified' | 'unverified' | 'pending_correction';
    source: string;
    totalCompatibleModels: number;
    otherCompatibleModels: CompatibleModelItem[];
  }>;
}

export interface BrandFilterItem {
  brandName: string;
  modelCount: number;
  comboCount: number;
  isOtherGroup?: boolean;
}

export interface SuggestItem {
  kind: 'model' | 'combo';
  label: string;
  sublabel: string;
  query: string;
}

export interface OfflineIndexPayload {
  version: string;
  brands: {
    featured: BrandFilterItem[];
    other: BrandFilterItem[];
    otherCombinedCount: number;
  };
  // [id, comboName, comboCode, description]
  combos: Array<[number, string, string, string]>;
  // [id, brandName, modelName, modelNumber, aliases]
  models: Array<[number, string, string, string, string]>;
  // [comboId, modelId]
  links: Array<[number, number]>;
}

export interface SearchResponse {
  query: string;
  mode: SearchMode;
  brand: string;
  totalCombos: number;
  tookMs: number;
  mobileMatches: MobileToComboMatch[];
  comboMatches: ComboResult[];
  stats: {
    totalCombosInDb: number;
    totalModelsInDb: number;
    verifiedCombosInDb: number;
  };
}

const FEATURED_SET = new Set<string>(FEATURED_BRANDS.map((b) => b.toLowerCase()));

export async function getDbOverviewStats(): Promise<{
  totalCombosInDb: number;
  totalModelsInDb: number;
  verifiedCombosInDb: number;
}> {
  const cached = appCache.get<{
    totalCombosInDb: number;
    totalModelsInDb: number;
    verifiedCombosInDb: number;
  }>('stats:overview');
  if (cached) return cached;

  const { rows } = await pool.query(`
    SELECT
      (SELECT COUNT(*)::int FROM universal_combos) AS total_combos,
      (SELECT COUNT(*)::int FROM mobile_models) AS total_models,
      (SELECT COUNT(*)::int FROM universal_combos WHERE verification_status = 'verified') AS verified_combos
  `);
  const stats = {
    totalCombosInDb: rows[0]?.total_combos ?? 0,
    totalModelsInDb: rows[0]?.total_models ?? 0,
    verifiedCombosInDb: rows[0]?.verified_combos ?? 0,
  };
  appCache.set('stats:overview', stats, 60_000);
  return stats;
}

export async function getBrandFilters(): Promise<{
  featured: BrandFilterItem[];
  other: BrandFilterItem[];
  otherCombinedCount: number;
}> {
  const cached = appCache.get<{
    featured: BrandFilterItem[];
    other: BrandFilterItem[];
    otherCombinedCount: number;
  }>('brands:filters');
  if (cached) return cached;

  const { rows } = await pool.query<{
    brand_name: string;
    model_count: number;
    combo_count: number;
  }>(`
    SELECT
      b.brand_name,
      COUNT(DISTINCT mm.id)::int AS model_count,
      COUNT(DISTINCT cc.combo_id)::int AS combo_count
    FROM brands b
    LEFT JOIN mobile_models mm ON mm.brand_id = b.id
    LEFT JOIN combo_compatibility cc ON cc.mobile_model_id = mm.id
    GROUP BY b.id, b.brand_name
    HAVING COUNT(DISTINCT cc.combo_id) > 0 OR COUNT(DISTINCT mm.id) > 0
    ORDER BY b.brand_name ASC
  `);

  const byLower = new Map<string, BrandFilterItem>();
  const other: BrandFilterItem[] = [];
  let otherCombinedCombos = 0;

  for (const r of rows) {
    const low = r.brand_name.toLowerCase();
    const item: BrandFilterItem = {
      brandName: r.brand_name,
      modelCount: r.model_count,
      comboCount: r.combo_count,
    };
    if (FEATURED_SET.has(low) || low === 'mi' || low === 'sam') {
      byLower.set(low, item);
    } else {
      other.push(item);
      otherCombinedCombos += r.combo_count;
    }
  }

  // Exact distinct combo & model count for unified Redmi / Xiaomi (Mi) and Samsung (SAM)
  const miGroupRes = await pool.query<{ model_count: number; combo_count: number }>(`
    SELECT
      COUNT(DISTINCT mm.id)::int AS model_count,
      COUNT(DISTINCT cc.combo_id)::int AS combo_count
    FROM brands b
    JOIN mobile_models mm ON mm.brand_id = b.id
    JOIN combo_compatibility cc ON cc.mobile_model_id = mm.id
    WHERE LOWER(b.brand_name) = ANY(ARRAY['redmi', 'xiaomi', 'mi'])
  `);

  const featured: BrandFilterItem[] = [];
  let addedMiGroup = false;
  for (const name of FEATURED_BRANDS) {
    const low = name.toLowerCase();
    if (low === 'redmi' || low === 'xiaomi') {
      if (!addedMiGroup) {
        addedMiGroup = true;
        const miStats = miGroupRes.rows[0];
        if (miStats && miStats.combo_count > 0) {
          featured.push({
            brandName: 'Redmi / Xiaomi (Mi)',
            modelCount: miStats.model_count,
            comboCount: miStats.combo_count,
          });
        }
      }
      continue;
    }
    const existing = byLower.get(low);
    if (existing && existing.comboCount > 0) {
      featured.push(existing);
    }
  }

  const result = {
    featured,
    other,
    otherCombinedCount: otherCombinedCombos,
  };
  appCache.set('brands:filters', result, 60_000);
  return result;
}

function buildBrandPredicate(brand: string, params: unknown[]): string {
  const clean = (brand || '').trim();
  if (!clean || clean.toLowerCase() === 'all') {
    return 'TRUE';
  }
  const low = clean.toLowerCase();
  if (low === 'other' || low === 'other brands') {
    params.push([...FEATURED_BRANDS, 'mi', 'sam'].map((b) => b.toLowerCase()));
    const idx = params.length;
    return `LOWER(b.brand_name) <> ALL($${idx}::text[])`;
  }
  if (low === 'samsung' || low === 'sam') {
    params.push(['samsung', 'sam']);
    const idx = params.length;
    return `LOWER(b.brand_name) = ANY($${idx}::text[])`;
  }
  if (low === 'mi' || low === 'redmi' || low === 'xiaomi' || low === 'redmi / xiaomi (mi)') {
    params.push(['mi', 'redmi', 'xiaomi']);
    const idx = params.length;
    return `LOWER(b.brand_name) = ANY($${idx}::text[])`;
  }
  params.push(low);
  const idx = params.length;
  return `LOWER(b.brand_name) = $${idx}`;
}

const BRAND_TYPO_MAP: Array<[RegExp, string]> = [
  [/\b(samgung|samsng|samsug|samsumg|smsung|samsun)\b/g, 'samsung'],
  [/\b(realmy|relme|realmi|ralme|reme)\b/g, 'realme'],
  [/\b(readmi|radmi|remdi|redme|rdmi|rdmmi)\b/g, 'redmi'],
  [/\b(vivio|viivo|vvo)\b/g, 'vivo'],
  [/\b(xaiomi|xiomi|xaomi|xiaom)\b/g, 'xiaomi'],
  [/\b(infinx|infnix|infinik|ifnix|infiinx)\b/g, 'infinix'],
  [/\b(techno|techo|tcno)\b/g, 'tecno'],
  [/\b(motrola|motrolla|motorla|motoroal)\b/g, 'motorola'],
  [/\b(onplus|onepluse)\b/g, 'oneplus'],
  [/\b(iphon|ipohne|ifone)\b/g, 'iphone'],
  [/\b(opoo|oppp)\b/g, 'oppo'],
  [/\b(pocco|poko)\b/g, 'poco'],
];

function normalizeBrandTypos(qLower: string): string {
  let out = qLower;
  for (const [re, target] of BRAND_TYPO_MAP) {
    out = out.replace(re, target);
  }
  return out;
}

function expandQuerySynonyms(qLower: string): { likes: string[]; compacts: string[] } {
  const fixed = normalizeBrandTypos(qLower);
  const variants = new Set<string>([qLower, fixed]);

  for (const base of [qLower, fixed]) {
    // SAM <-> Samsung equivalence
    if (/^sam[\s.\-]/.test(base)) {
      variants.add(base.replace(/^sam[\s.\-]+/, 'samsung '));
    } else if (base === 'sam') {
      variants.add('samsung');
    } else if (/^sam[a-z]\d+/.test(base)) {
      variants.add(`samsung ${base.slice(3)}`);
    } else if (base.startsWith('samsung ')) {
      variants.add(`sam ${base.slice(8)}`);
    }

    // Mi <-> Redmi <-> Xiaomi equivalence
    const miMatch = base.match(/^(mi|redmi|xiaomi)(?:[\s.\-]+(.*))?$/);
    if (miMatch) {
      const rest = (miMatch[2] || '').trim();
      for (const prefix of ['mi', 'redmi', 'xiaomi']) {
        variants.add(rest ? `${prefix} ${rest}` : prefix);
      }
    } else {
      const compactMi = base.match(/^(mi|redmi|xiaomi)([a-z0-9]+)$/);
      if (compactMi) {
        const rest = compactMi[2];
        for (const prefix of ['mi', 'redmi', 'xiaomi']) {
          variants.add(`${prefix} ${rest}`);
          variants.add(`${prefix}${rest}`);
        }
      }
    }
  }

  const likes: string[] = [];
  const compacts: string[] = [];
  for (const v of variants) {
    likes.push(`%${v}%`);
    const c = compactAlnum(v);
    if (c.length >= 2) compacts.push(`%${c}%`);
  }
  return {
    likes: [...new Set(likes)],
    compacts: [...new Set(compacts)],
  };
}

const LEADING_BRAND_RE =
  /^(?:samsung|vivo|oppo|realme|redmi|xiaomi|poco|oneplus|motorola|moto|infinix|tecno|itel|lava|nokia|iqoo|apple|nothing|honor|huawei|mi)\b[\s:-]*/i;

/**
 * Identify hardware/chassis/FCC model numbers (e.g. CPH2344, SM-A125, RMX3261,
 * V2046, M2006C3LG, 2201117TY, XT2153, X6840, KL4) so consumer marketing names
 * like A12, Y20, or Oppo A57 appear before numeric/code identifiers in results.
 */
export function isCodeLikeModelName(brandName: string, modelName: string): boolean {
  let token = (modelName || '').trim();
  if (!token) return false;

  // Strip one optional leading brand token (e.g., "Samsung SM-A125" -> "SM-A125")
  token = token.replace(LEADING_BRAND_RE, '').trim() || token;

  // Purely numeric or starts with 4+ digits (e.g., 2201117TY, 2109119DG)
  if (/^\d{4,}[a-z0-9-]*$/i.test(token)) return true;

  // Hyphenated OEM board/model numbers (e.g., SM-A125, TA-1334, XT-2153, STK-LX1)
  if (/^[a-z]{2,4}-[a-z0-9-]{3,}$/i.test(token)) return true;

  // Remaining patterns apply to compact code-like strings without multi-word marketing labels
  if (/\s/.test(token)) return false;

  // Known OEM model-number prefixes + 3+ digits (CPH2344, RMX3261, PEEM00, PD2034F, LE2115, XT2153)
  if (
    /^(?:cph|rmx|pe[a-z]{1,2}|pd[a-z]{0,2}|pg[a-z]{1,2}|ph[a-z]{1,2}|pj[a-z]{1,2}|pf[a-z]{1,2}|p[a-z]{2,3}|le|ne|kb|gm|hd|ac|be|de|dn|mt|xt)\d{3,}[a-z0-9-]*$/i.test(
      token,
    )
  ) {
    return true;
  }

  // Single-letter + 4+ digits factory codes (V2046, V2085, I2201, X6840, M2006C3LG)
  if (/^[vixm]\d{4}[a-z0-9]*$/i.test(token)) return true;

  // Infinix X-series 3-digit board numbers like X657, X688B (excluding X100/X200/X300 marketing series)
  if (/^x(?!100\b|200\b|300\b)\d{3}[a-z0-9]*$/i.test(token)) return true;

  // Transsion (Infinix/Tecno/Itel) & Lava compact board codes (A661L, P671L, ID3K, CF7, CK6, KL4, KN8, LZX419)
  if (/^(?:a6\d{2}|p6\d{2}|s6\d{2}|lzx\d+|id\d[a-z0-9]+|c[fk]\d[a-z0-9]*|k[f-n]\d[a-z0-9]*|l[f-n]\d[a-z0-9]*)[a-z0-9]*$/i.test(token)) {
    return true;
  }

  // Samsung 3-digit numeric shorthand without space (A125, A127, A235, M127, E236)
  if (/samsung/i.test(brandName) && /^[amfesjg]\d{3}[a-z]?$/i.test(token)) {
    return true;
  }

  // Generic 2-5 letters followed immediately by 4+ digits (AB1234, LMG900)
  if (/^[a-z]{2,5}\d{4,}[a-z0-9]*$/i.test(token)) return true;

  return false;
}

export function compareModelsNameFirst(
  a: { brandName: string; modelName: string },
  b: { brandName: string; modelName: string },
): number {
  const codeDiff =
    (isCodeLikeModelName(a.brandName, a.modelName) ? 1 : 0) -
    (isCodeLikeModelName(b.brandName, b.modelName) ? 1 : 0);
  if (codeDiff !== 0) return codeDiff;

  const brandDiff = a.brandName.localeCompare(b.brandName, undefined, { sensitivity: 'base' });
  if (brandDiff !== 0) return brandDiff;

  return a.modelName.localeCompare(b.modelName, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

async function fetchModelsForComboIds(comboIds: number[]): Promise<Map<number, CompatibleModelItem[]>> {
  const map = new Map<number, CompatibleModelItem[]>();
  if (comboIds.length === 0) return map;

  const { rows } = await pool.query<{
    combo_id: number;
    compatibility_id: number;
    mobile_model_id: number;
    brand_name: string;
    model_name: string;
    model_number: string;
    aliases: string;
    verification_status: 'verified' | 'unverified' | 'pending_correction';
    source: string;
  }>(
    `
    SELECT
      cc.combo_id,
      cc.id AS compatibility_id,
      mm.id AS mobile_model_id,
      b.brand_name,
      mm.model_name,
      mm.model_number,
      mm.aliases,
      cc.verification_status,
      cc.source
    FROM combo_compatibility cc
    JOIN mobile_models mm ON mm.id = cc.mobile_model_id
    JOIN brands b ON b.id = mm.brand_id
    WHERE cc.combo_id = ANY($1::int[])
    ORDER BY b.brand_name ASC, mm.model_name ASC
    `,
    [comboIds],
  );

  for (const r of rows) {
    const list = map.get(r.combo_id) ?? [];
    list.push({
      compatibilityId: r.compatibility_id,
      mobileModelId: r.mobile_model_id,
      brandName: r.brand_name,
      modelName: r.model_name,
      modelNumber: r.model_number,
      aliases: r.aliases,
      verificationStatus: r.verification_status,
      source: r.source,
    });
    map.set(r.combo_id, list);
  }
  for (const [cid, list] of map.entries()) {
    list.sort(compareModelsNameFirst);
    map.set(cid, list);
  }
  return map;
}

export async function searchUniversalCombos(options: {
  query?: string;
  mode?: SearchMode;
  brand?: string;
  verifiedOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<SearchResponse> {
  const start = performance.now();
  const mode: SearchMode =
    options.mode === 'mobile' || options.mode === 'combo' ? options.mode : 'auto';
  const brand = (options.brand || 'all').trim() || 'all';
  const verifiedOnly = Boolean(options.verifiedOnly);
  const limit = Math.min(Math.max(Number(options.limit) || 25, 1), 40);
  const offset = Math.min(Math.max(Number(options.offset) || 0, 0), 150);

  const rawQuery = (options.query || '').trim();
  const cacheKey = `search:${mode}:${brand.toLowerCase()}:${verifiedOnly}:${limit}:${offset}:${rawQuery.toLowerCase()}`;
  const cached = appCache.get<SearchResponse>(cacheKey);
  if (cached) {
    return { ...cached, tookMs: Math.round((performance.now() - start) * 100) / 100 };
  }

  const stats = await getDbOverviewStats();

  // Browse-by-brand mode when query is empty (instant initial results or brand filter selection)
  if (!rawQuery) {
    const params: unknown[] = [];
    const brandSql = buildBrandPredicate(brand, params);
    const verifiedSql = verifiedOnly ? `AND uc.verification_status = 'verified'` : '';
    const isSpecificBrand = brand.toLowerCase() !== 'all' && brand.toLowerCase() !== 'other';
    let brandOrderSql = '';
    if (isSpecificBrand) {
      params.push(brand.toLowerCase());
      const bIdx = params.length;
      brandOrderSql = `
        CASE
          WHEN LOWER(uc.combo_name) LIKE $${bIdx} || '%' THEN 0
          WHEN LOWER(uc.combo_name) LIKE '%' || $${bIdx} || '%' THEN 1
          ELSE 2
        END,`;
    }

    params.push(limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const comboRowsRes = await pool.query<{
      id: number;
      combo_name: string;
      combo_code: string;
      description: string;
      verification_status: 'verified' | 'unverified' | 'pending_correction';
      source: string;
      total_count: number;
    }>(
      `
      SELECT
        uc.id,
        uc.combo_name,
        uc.combo_code,
        uc.description,
        uc.verification_status,
        uc.source,
        COUNT(*) OVER()::int AS total_count
      FROM universal_combos uc
      WHERE EXISTS (
        SELECT 1
        FROM combo_compatibility cc
        JOIN mobile_models mm ON mm.id = cc.mobile_model_id
        JOIN brands b ON b.id = mm.brand_id
        WHERE cc.combo_id = uc.id AND ${brandSql}
      )
      ${verifiedSql}
      ORDER BY
        ${brandOrderSql}
        CASE WHEN uc.verification_status = 'verified' THEN 0 ELSE 1 END,
        uc.combo_name ASC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
      `,
      params,
    );

    const comboIds = comboRowsRes.rows.map((r) => r.id);
    const modelsMap = await fetchModelsForComboIds(comboIds);
    const comboMatches: ComboResult[] = comboRowsRes.rows.map((r) => {
      const models = modelsMap.get(r.id) ?? [];
      return {
        id: r.id,
        comboName: r.combo_name,
        comboCode: r.combo_code,
        description: r.description,
        verificationStatus: r.verification_status,
        source: r.source,
        totalCompatibleModels: models.length,
        compatibleModels: models,
        matchType: 'combo',
        score: r.verification_status === 'verified' ? 10 : 5,
      };
    });

    const response: SearchResponse = {
      query: '',
      mode,
      brand,
      totalCombos: comboRowsRes.rows[0]?.total_count ?? 0,
      tookMs: Math.round((performance.now() - start) * 100) / 100,
      mobileMatches: [],
      comboMatches,
      stats,
    };
    appCache.set(cacheKey, response, 45_000);
    return response;
  }

  const validation = validateSearchQuery(rawQuery);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid search query.');
  }

  const q = validation.query;
  const qLower = q.toLowerCase();
  const qCompact = compactAlnum(q);
  const { likes: qLikes, compacts: qCompacts } = expandQuerySynonyms(qLower);

  // 1. Mobile-to-Combo Matches (when mode is 'auto' or 'mobile')
  let mobileMatches: MobileToComboMatch[] = [];
  const comboMatchedViaMobile = new Map<number, { models: string[]; score: number }>();

  if (mode === 'auto' || mode === 'mobile') {
    const mParams: unknown[] = [qLower, qLikes, qCompact, qCompacts];
    const mBrandSql = buildBrandPredicate(brand, mParams);
    const mVerifiedSql = verifiedOnly ? `AND uc.verification_status = 'verified'` : '';

    const mobileRowsRes = await pool.query<{
      mobile_model_id: number;
      brand_name: string;
      model_name: string;
      model_number: string;
      aliases: string;
      combo_id: number;
      combo_name: string;
      combo_code: string;
      description: string;
      combo_verified: 'verified' | 'unverified' | 'pending_correction';
      link_verified: 'verified' | 'unverified' | 'pending_correction';
      source: string;
      rank_score: number;
    }>(
      `
      WITH matched_models AS (
        SELECT
          mm.id,
          b.brand_name,
          mm.model_name,
          mm.model_number,
          mm.aliases,
          (
            CASE
              WHEN LOWER(mm.model_name) = $1 OR LOWER(mm.model_number) = $1 THEN 100
              WHEN LOWER(REGEXP_REPLACE(mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) = $3 THEN 95
              WHEN LOWER(mm.model_name) LIKE $1 || '%' OR LOWER(mm.model_number) LIKE $1 || '%' THEN 80
              WHEN LOWER(mm.model_name) LIKE ANY($2::text[]) OR LOWER(mm.model_number) LIKE ANY($2::text[]) THEN 70
              WHEN LOWER(mm.aliases) LIKE ANY($2::text[]) THEN 65
              ELSE 50
            END
          ) AS rank_score
        FROM mobile_models mm
        JOIN brands b ON b.id = mm.brand_id
        WHERE ${mBrandSql}
          AND (
            LOWER(mm.model_name) LIKE ANY($2::text[])
            OR LOWER(mm.model_number) LIKE ANY($2::text[])
            OR LOWER(mm.aliases) LIKE ANY($2::text[])
            OR (ARRAY_LENGTH($4::text[], 1) > 0 AND LOWER(REGEXP_REPLACE(b.brand_name || mm.model_name || ' ' || mm.model_number || ' ' || mm.aliases, '[^a-zA-Z0-9]+', '', 'g')) LIKE ANY($4::text[]))
          )
        ORDER BY rank_score DESC, LENGTH(mm.model_name) ASC, mm.model_name ASC
        LIMIT 60
      )
      SELECT
        m.id AS mobile_model_id,
        m.brand_name,
        m.model_name,
        m.model_number,
        m.aliases,
        uc.id AS combo_id,
        uc.combo_name,
        uc.combo_code,
        uc.description,
        uc.verification_status AS combo_verified,
        cc.verification_status AS link_verified,
        COALESCE(NULLIF(cc.source, ''), uc.source) AS source,
        m.rank_score
      FROM matched_models m
      JOIN combo_compatibility cc ON cc.mobile_model_id = m.id
      JOIN universal_combos uc ON uc.id = cc.combo_id
      WHERE 1=1 ${mVerifiedSql}
      ORDER BY
        m.rank_score DESC,
        CASE WHEN uc.verification_status = 'verified' THEN 0 ELSE 1 END,
        m.model_name ASC,
        uc.combo_name ASC
      `,
      mParams,
    );

    const uniqueComboIds = [...new Set(mobileRowsRes.rows.map((r) => r.combo_id))];
    const comboModelsMap = await fetchModelsForComboIds(uniqueComboIds);

    const groupedByMobile = new Map<number, MobileToComboMatch>();
    const mobileTopRank = new Map<number, number>();
    for (const r of mobileRowsRes.rows) {
      mobileTopRank.set(
        r.mobile_model_id,
        Math.max(mobileTopRank.get(r.mobile_model_id) ?? 0, r.rank_score),
      );
      let entry = groupedByMobile.get(r.mobile_model_id);
      if (!entry) {
        entry = {
          mobileModelId: r.mobile_model_id,
          brandName: r.brand_name,
          modelName: r.model_name,
          modelNumber: r.model_number,
          aliases: r.aliases,
          combos: [],
        };
        groupedByMobile.set(r.mobile_model_id, entry);
      }

      const allComboModels = comboModelsMap.get(r.combo_id) ?? [];
      const otherModels = allComboModels.filter((m) => m.mobileModelId !== r.mobile_model_id);

      entry.combos.push({
        id: r.combo_id,
        comboName: r.combo_name,
        comboCode: r.combo_code,
        description: r.description,
        verificationStatus: r.combo_verified,
        linkVerificationStatus: r.link_verified,
        source: r.source,
        totalCompatibleModels: allComboModels.length,
        otherCompatibleModels: otherModels,
      });

      const prev = comboMatchedViaMobile.get(r.combo_id) ?? { models: [], score: 0 };
      if (!prev.models.includes(r.model_name)) prev.models.push(r.model_name);
      prev.score = Math.max(prev.score, r.rank_score);
      comboMatchedViaMobile.set(r.combo_id, prev);
    }

    mobileMatches = [...groupedByMobile.values()]
      .sort((a, b) => {
        const scoreA = mobileTopRank.get(a.mobileModelId) ?? 0;
        const scoreB = mobileTopRank.get(b.mobileModelId) ?? 0;
        // Exact match on a searched code (e.g. searching "CPH2344" directly) stays first;
        // otherwise prioritize consumer names (A12, Y20) ahead of code numbers (SM-A125, CPH2344).
        const exactA = scoreA >= 95 ? 0 : 1;
        const exactB = scoreB >= 95 ? 0 : 1;
        if (exactA !== exactB) return exactA - exactB;

        const codeA = isCodeLikeModelName(a.brandName, a.modelName) ? 1 : 0;
        const codeB = isCodeLikeModelName(b.brandName, b.modelName) ? 1 : 0;
        if (codeA !== codeB) return codeA - codeB;

        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.modelName.localeCompare(b.modelName, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      })
      .slice(0, 30);
  }

  // 2. Combo-to-Mobile Matches (and unified combo list)
  const comboScoreMap = new Map<number, { matchType: 'mobile' | 'combo' | 'both'; score: number; matchedModels: string[] }>();

  for (const [cid, info] of comboMatchedViaMobile.entries()) {
    comboScoreMap.set(cid, {
      matchType: 'mobile',
      score: info.score,
      matchedModels: info.models,
    });
  }

  if (mode === 'auto' || mode === 'combo') {
    const cParams: unknown[] = [qLower, qLikes, qCompact, qCompacts];
    const cBrandSql =
      brand.toLowerCase() === 'all'
        ? 'TRUE'
        : `EXISTS (
            SELECT 1
            FROM combo_compatibility cc2
            JOIN mobile_models mm2 ON mm2.id = cc2.mobile_model_id
            JOIN brands b ON b.id = mm2.brand_id
            WHERE cc2.combo_id = uc.id AND ${buildBrandPredicate(brand, cParams)}
          )`;
    const cVerifiedSql = verifiedOnly ? `AND uc.verification_status = 'verified'` : '';

    const comboDirectRes = await pool.query<{
      id: number;
      combo_score: number;
    }>(
      `
      SELECT
        uc.id,
        (
          CASE
            WHEN LOWER(uc.combo_code) = $1 OR LOWER(uc.combo_name) = $1 THEN 110
            WHEN LOWER(REGEXP_REPLACE(uc.combo_code, '[^a-zA-Z0-9]+', '', 'g')) = $3 THEN 105
            WHEN LOWER(uc.combo_code) LIKE $1 || '%' OR LOWER(uc.combo_name) LIKE $1 || '%' THEN 90
            ELSE 60
          END
        ) AS combo_score
      FROM universal_combos uc
      WHERE ${cBrandSql}
        ${cVerifiedSql}
        AND (
          LOWER(uc.combo_name) LIKE ANY($2::text[])
          OR LOWER(uc.combo_code) LIKE ANY($2::text[])
          OR LOWER(uc.description) LIKE ANY($2::text[])
          OR (ARRAY_LENGTH($4::text[], 1) > 0 AND (
            LOWER(REGEXP_REPLACE(uc.combo_code, '[^a-zA-Z0-9]+', '', 'g')) LIKE ANY($4::text[])
            OR LOWER(REGEXP_REPLACE(uc.combo_name, '[^a-zA-Z0-9]+', '', 'g')) LIKE ANY($4::text[])
          ))
        )
      ORDER BY combo_score DESC, uc.combo_name ASC
      LIMIT 40
      `,
      cParams,
    );

    for (const r of comboDirectRes.rows) {
      const prev = comboScoreMap.get(r.id);
      if (prev) {
        comboScoreMap.set(r.id, {
          matchType: 'both',
          score: Math.max(prev.score, r.combo_score) + 15,
          matchedModels: prev.matchedModels,
        });
      } else {
        comboScoreMap.set(r.id, {
          matchType: 'combo',
          score: r.combo_score,
          matchedModels: [],
        });
      }
    }
  }

  const allSortedIds = [...comboScoreMap.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .map(([id]) => id);

  const pagedIds = allSortedIds.slice(offset, offset + limit);

  let comboMatches: ComboResult[] = [];
  if (pagedIds.length > 0) {
    const { rows: comboRows } = await pool.query<{
      id: number;
      combo_name: string;
      combo_code: string;
      description: string;
      verification_status: 'verified' | 'unverified' | 'pending_correction';
      source: string;
    }>(
      `
      SELECT id, combo_name, combo_code, description, verification_status, source
      FROM universal_combos
      WHERE id = ANY($1::int[])
      `,
      [pagedIds],
    );

    const comboById = new Map(comboRows.map((c) => [c.id, c]));
    const modelsMap = await fetchModelsForComboIds(pagedIds);

    comboMatches = pagedIds
      .map((id): ComboResult | null => {
        const c = comboById.get(id);
        if (!c) return null;
        const meta = comboScoreMap.get(id)!;
        const models = modelsMap.get(id) ?? [];
        return {
          id: c.id,
          comboName: c.combo_name,
          comboCode: c.combo_code,
          description: c.description,
          verificationStatus: c.verification_status,
          source: c.source,
          totalCompatibleModels: models.length,
          compatibleModels: models,
          matchedModels: meta.matchedModels,
          matchType: meta.matchType,
          score: meta.score,
        };
      })
      .filter((x): x is ComboResult => x !== null);
  }

  // Typo fallback when SQL exact/substring returns no hits for >= 4 alnum queries
  if (q && compactAlnum(q).length >= 4 && mobileMatches.length === 0 && comboMatches.length === 0) {
    const fuzzyQuery = await findBestFuzzyCandidate(q, brand);
    if (fuzzyQuery && fuzzyQuery.toLowerCase() !== q.toLowerCase()) {
      return searchUniversalCombos({
        query: fuzzyQuery,
        mode,
        brand,
        verifiedOnly,
        limit,
        offset,
      });
    }
  }

  const response: SearchResponse = {
    query: q,
    mode,
    brand,
    totalCombos: allSortedIds.length,
    tookMs: Math.round((performance.now() - start) * 100) / 100,
    mobileMatches,
    comboMatches,
    stats,
  };
  appCache.set(cacheKey, response, 45_000);
  return response;
}

export async function getComboById(id: number): Promise<ComboResult | null> {
  const cacheKey = `combo:${id}`;
  const cached = appCache.get<ComboResult>(cacheKey);
  if (cached) return cached;

  const { rows } = await pool.query<{
    id: number;
    combo_name: string;
    combo_code: string;
    description: string;
    verification_status: 'verified' | 'unverified' | 'pending_correction';
    source: string;
  }>(
    `SELECT id, combo_name, combo_code, description, verification_status, source
     FROM universal_combos
     WHERE id = $1`,
    [id],
  );
  if (rows.length === 0) return null;

  const c = rows[0];
  const modelsMap = await fetchModelsForComboIds([id]);
  const models = modelsMap.get(id) ?? [];

  const result: ComboResult = {
    id: c.id,
    comboName: c.combo_name,
    comboCode: c.combo_code,
    description: c.description,
    verificationStatus: c.verification_status,
    source: c.source,
    totalCompatibleModels: models.length,
    compatibleModels: models,
    matchType: 'combo',
    score: 100,
  };
  appCache.set(cacheKey, result, 60_000);
  return result;
}

export function toSeoSlug(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

export async function getComboByIdOrSlug(idOrSlug: string): Promise<ComboResult | null> {
  const clean = (idOrSlug || '').trim();
  if (!clean) return null;

  if (/^\d+$/.test(clean)) {
    return getComboById(Number(clean));
  }
  const trailingId = clean.match(/-(\d+)$/);
  if (trailingId) {
    const byId = await getComboById(Number(trailingId[1]));
    if (byId) return byId;
  }

  const compactSlug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!compactSlug) return null;

  const { rows } = await pool.query<{ id: number }>(
    `
    SELECT id
    FROM universal_combos
    WHERE LOWER(REGEXP_REPLACE(combo_name, '[^a-zA-Z0-9]+', '', 'g')) = $1
       OR LOWER(REGEXP_REPLACE(combo_code, '[^a-zA-Z0-9]+', '', 'g')) = $1
    ORDER BY id ASC
    LIMIT 1
    `,
    [compactSlug],
  );
  if (rows.length === 0) return null;
  return getComboById(rows[0].id);
}

export async function getMobileModelByIdOrSlug(idOrSlug: string): Promise<MobileToComboMatch | null> {
  const clean = (idOrSlug || '').trim();
  if (!clean) return null;

  const cacheKey = `model:${clean.toLowerCase()}`;
  const cached = appCache.get<MobileToComboMatch>(cacheKey);
  if (cached) return cached;

  let modelRow: {
    id: number;
    brand_name: string;
    model_name: string;
    model_number: string;
    aliases: string;
  } | null = null;

  const trailingId = /^\d+$/.test(clean) ? clean : clean.match(/-(\d+)$/)?.[1];
  if (trailingId) {
    const { rows } = await pool.query<{
      id: number;
      brand_name: string;
      model_name: string;
      model_number: string;
      aliases: string;
    }>(
      `
      SELECT mm.id, b.brand_name, mm.model_name, mm.model_number, mm.aliases
      FROM mobile_models mm
      JOIN brands b ON b.id = mm.brand_id
      WHERE mm.id = $1
      `,
      [Number(trailingId)],
    );
    modelRow = rows[0] ?? null;
  }

  if (!modelRow) {
    const compactSlug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!compactSlug) return null;
    const { rows } = await pool.query<{
      id: number;
      brand_name: string;
      model_name: string;
      model_number: string;
      aliases: string;
    }>(
      `
      SELECT mm.id, b.brand_name, mm.model_name, mm.model_number, mm.aliases
      FROM mobile_models mm
      JOIN brands b ON b.id = mm.brand_id
      WHERE LOWER(REGEXP_REPLACE(mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) = $1
         OR LOWER(REGEXP_REPLACE(b.brand_name || mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) = $1
      ORDER BY mm.id ASC
      LIMIT 1
      `,
      [compactSlug],
    );
    modelRow = rows[0] ?? null;
  }

  if (!modelRow) return null;

  const { rows: linkRows } = await pool.query<{
    combo_id: number;
    combo_name: string;
    combo_code: string;
    description: string;
    combo_verified: 'verified' | 'unverified' | 'pending_correction';
    link_verified: 'verified' | 'unverified' | 'pending_correction';
    source: string;
  }>(
    `
    SELECT
      uc.id AS combo_id,
      uc.combo_name,
      uc.combo_code,
      uc.description,
      uc.verification_status AS combo_verified,
      cc.verification_status AS link_verified,
      COALESCE(NULLIF(cc.source, ''), uc.source) AS source
    FROM combo_compatibility cc
    JOIN universal_combos uc ON uc.id = cc.combo_id
    WHERE cc.mobile_model_id = $1
    ORDER BY uc.combo_name ASC
    `,
    [modelRow.id],
  );

  const comboIds = linkRows.map((r) => r.combo_id);
  const comboModelsMap = await fetchModelsForComboIds(comboIds);

  const match: MobileToComboMatch = {
    mobileModelId: modelRow.id,
    brandName: modelRow.brand_name,
    modelName: modelRow.model_name,
    modelNumber: modelRow.model_number,
    aliases: modelRow.aliases,
    combos: linkRows.map((r) => {
      const allModels = comboModelsMap.get(r.combo_id) ?? [];
      return {
        id: r.combo_id,
        comboName: r.combo_name,
        comboCode: r.combo_code,
        description: r.description,
        verificationStatus: r.combo_verified,
        linkVerificationStatus: r.link_verified,
        source: r.source,
        totalCompatibleModels: allModels.length,
        otherCompatibleModels: allModels.filter((m) => m.mobileModelId !== modelRow!.id),
      };
    }),
  };

  appCache.set(cacheKey, match, 60_000);
  return match;
}

export async function resolveBrandBySlug(slug: string): Promise<string | null> {
  const cleanSlug = toSeoSlug(slug);
  if (!cleanSlug) return null;
  if (cleanSlug === 'other-brands' || cleanSlug === 'other') return 'Other brands';
  if (['redmi', 'xiaomi', 'mi', 'redmi-xiaomi-mi'].includes(cleanSlug)) {
    return 'Redmi / Xiaomi (Mi)';
  }
  const brands = await getBrandFilters();
  for (const b of brands.featured) {
    if (toSeoSlug(b.brandName) === cleanSlug) return b.brandName;
  }
  for (const b of brands.other) {
    if (toSeoSlug(b.brandName) === cleanSlug) return b.brandName;
  }
  return null;
}

function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) dp[j] = prev;
      else dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[b.length];
}

function diceBigrams(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const mapA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = mapA.get(bg) ?? 0;
    if (cnt > 0) {
      hits++;
      mapA.set(bg, cnt - 1);
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

async function findBestFuzzyCandidate(rawQuery: string, brand: string): Promise<string | null> {
  const qNorm = compactAlnum(normalizeBrandTypos(rawQuery.toLowerCase()));
  if (qNorm.length < 4) return null;
  const idx = await getOfflineSearchIndex();

  const brandLow = (brand || 'all').toLowerCase();
  const maxDist = qNorm.length >= 7 ? 2 : 1;
  let bestLabel: string | null = null;
  let bestScore = 0;

  for (const [, brandName, modelName] of idx.models) {
    if (brandLow !== 'all' && brandLow !== 'other brands') {
      if (brandLow === 'redmi / xiaomi (mi)' || brandLow === 'mi' || brandLow === 'redmi' || brandLow === 'xiaomi') {
        if (!['redmi', 'xiaomi', 'mi'].includes(brandName.toLowerCase())) continue;
      } else if (brandName.toLowerCase() !== brandLow) {
        continue;
      }
    }
    const mNorm = compactAlnum(modelName);
    const bmNorm = compactAlnum(`${brandName} ${modelName}`);
    for (const cand of [mNorm, bmNorm]) {
      if (cand.length < 3) continue;
      const dist = boundedEditDistance(qNorm, cand, maxDist);
      const dice = diceBigrams(qNorm, cand);
      let score = 0;
      if (dist <= maxDist) score = 100 - dist * 15 + dice * 10;
      else if (dice >= 0.72) score = dice * 75;
      if (score > bestScore && score >= 54) {
        bestScore = score;
        bestLabel = modelName;
      }
    }
  }

  for (const [, comboName] of idx.combos) {
    const cNorm = compactAlnum(comboName);
    if (cNorm.length < 3) continue;
    const dist = boundedEditDistance(qNorm, cNorm, maxDist);
    const dice = diceBigrams(qNorm, cNorm);
    let score = 0;
    if (dist <= maxDist) score = 98 - dist * 15 + dice * 10;
    else if (dice >= 0.74) score = dice * 74;
    if (score > bestScore && score >= 54) {
      bestScore = score;
      bestLabel = comboName;
    }
  }
  return bestLabel;
}

export async function getSearchSuggestions(rawQuery: string, brand = 'all'): Promise<SuggestItem[]> {
  const check = validateSearchQuery(rawQuery);
  if (!check.valid) return [];
  const q = check.query;
  if (!q || q.length < 2) return [];
  const brandClean = (brand || 'all').trim();
  const cacheKey = `suggest:${q.toLowerCase()}:${brandClean.toLowerCase()}`;
  const cached = appCache.get<SuggestItem[]>(cacheKey);
  if (cached) return cached;

  const qLower = q.toLowerCase();
  const qCompact = compactAlnum(normalizeBrandTypos(qLower));
  const { likes, compacts } = expandQuerySynonyms(qLower);

  const mParams: unknown[] = [qLower, likes, qCompact, compacts];
  const mBrandSql = buildBrandPredicate(brandClean, mParams);

  const [modelRes, comboRes] = await Promise.all([
    pool.query<{
      id: number;
      brand_name: string;
      model_name: string;
      combo_count: number;
      score: number;
    }>(
      `
      SELECT
        mm.id,
        b.brand_name,
        mm.model_name,
        COUNT(cc.id)::int AS combo_count,
        CASE
          WHEN LOWER(mm.model_name) = $1 THEN 100
          WHEN LOWER(REGEXP_REPLACE(mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) = $3 THEN 95
          WHEN LOWER(mm.model_name) LIKE $1 || '%' THEN 85
          ELSE 70
        END AS score
      FROM mobile_models mm
      JOIN brands b ON b.id = mm.brand_id
      JOIN combo_compatibility cc ON cc.mobile_model_id = mm.id
      WHERE ${mBrandSql}
        AND (
          LOWER(mm.model_name) LIKE ANY($2::text[])
          OR LOWER(mm.model_number) LIKE ANY($2::text[])
          OR (ARRAY_LENGTH($4::text[], 1) > 0 AND LOWER(REGEXP_REPLACE(b.brand_name || mm.model_name, '[^a-zA-Z0-9]+', '', 'g')) LIKE ANY($4::text[]))
        )
      GROUP BY mm.id, b.brand_name, mm.model_name
      ORDER BY score DESC, LENGTH(mm.model_name) ASC, mm.model_name ASC
      LIMIT 20
      `,
      mParams,
    ),
    pool.query<{
      id: number;
      combo_name: string;
      model_count: number;
      score: number;
    }>(
      `
      SELECT
        uc.id,
        uc.combo_name,
        COUNT(cc.id)::int AS model_count,
        CASE
          WHEN LOWER(uc.combo_name) = $1 OR LOWER(uc.combo_code) = $1 THEN 100
          WHEN LOWER(REGEXP_REPLACE(uc.combo_name, '[^a-zA-Z0-9]+', '', 'g')) = $3 THEN 95
          WHEN LOWER(uc.combo_name) LIKE $1 || '%' THEN 85
          ELSE 70
        END AS score
      FROM universal_combos uc
      LEFT JOIN combo_compatibility cc ON cc.combo_id = uc.id
      WHERE LOWER(uc.combo_name) LIKE ANY($2::text[])
         OR LOWER(uc.combo_code) LIKE ANY($2::text[])
         OR (ARRAY_LENGTH($4::text[], 1) > 0 AND LOWER(REGEXP_REPLACE(uc.combo_name, '[^a-zA-Z0-9]+', '', 'g')) LIKE ANY($4::text[]))
      GROUP BY uc.id, uc.combo_name
      ORDER BY score DESC, model_count DESC, uc.combo_name ASC
      LIMIT 8
      `,
      [qLower, likes, qCompact, compacts],
    ),
  ]);

  const sortedModels = [...modelRes.rows].sort((a, b) => {
    const codeDiff =
      (isCodeLikeModelName(a.brand_name, a.model_name) ? 1 : 0) -
      (isCodeLikeModelName(b.brand_name, b.model_name) ? 1 : 0);
    if (codeDiff !== 0) return codeDiff;
    if (b.score !== a.score) return b.score - a.score;
    return a.model_name.localeCompare(b.model_name, undefined, { numeric: true, sensitivity: 'base' });
  });

  const out: SuggestItem[] = [];
  const seen = new Set<string>();

  for (const m of sortedModels.slice(0, 6)) {
    const k = `m:${m.model_name.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      kind: 'model',
      label: m.model_name,
      sublabel: m.brand_name,
      query: m.model_name,
    });
  }

  for (const c of comboRes.rows.slice(0, 3)) {
    const k = `c:${c.combo_name.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      kind: 'combo',
      label: c.combo_name,
      sublabel: `${c.model_count} models`,
      query: c.combo_name,
    });
  }

  if (out.length === 0 && qCompact.length >= 4) {
    const fuzzy = await findBestFuzzyCandidate(q, brandClean);
    if (fuzzy) {
      out.push({
        kind: 'model',
        label: fuzzy,
        sublabel: 'Did you mean',
        query: fuzzy,
      });
    }
  }

  const finalSuggestions = out.slice(0, 8);
  appCache.set(cacheKey, finalSuggestions, 60_000);
  return finalSuggestions;
}

export async function getOfflineSearchIndex(): Promise<OfflineIndexPayload> {
  const cacheKey = 'offline:index:v1';
  const cached = appCache.get<OfflineIndexPayload>(cacheKey);
  if (cached) return cached;

  const [brands, combosRes, modelsRes, linksRes] = await Promise.all([
    getBrandFilters(),
    pool.query<{ id: number; combo_name: string; combo_code: string; description: string }>(
      `SELECT id, combo_name, combo_code, description FROM universal_combos ORDER BY id ASC`,
    ),
    pool.query<{ id: number; brand_name: string; model_name: string; model_number: string; aliases: string }>(
      `SELECT mm.id, b.brand_name, mm.model_name, mm.model_number, mm.aliases
       FROM mobile_models mm
       JOIN brands b ON b.id = mm.brand_id
       ORDER BY mm.id ASC`,
    ),
    pool.query<{ combo_id: number; mobile_model_id: number }>(
      `SELECT cc.combo_id, cc.mobile_model_id
       FROM combo_compatibility cc
       JOIN mobile_models mm ON mm.id = cc.mobile_model_id
       JOIN brands b ON b.id = mm.brand_id
       ORDER BY cc.combo_id ASC, b.brand_name ASC, mm.model_name ASC`,
    ),
  ]);

  const payload: OfflineIndexPayload = {
    version: `${combosRes.rows.length}-${modelsRes.rows.length}-${linksRes.rows.length}`,
    brands,
    combos: combosRes.rows.map((c) => [c.id, c.combo_name, c.combo_code, c.description]),
    models: modelsRes.rows.map((m) => [m.id, m.brand_name, m.model_name, m.model_number, m.aliases]),
    links: linksRes.rows.map((l) => [l.combo_id, l.mobile_model_id]),
  };
  appCache.set(cacheKey, payload, 300_000);
  return payload;
}
