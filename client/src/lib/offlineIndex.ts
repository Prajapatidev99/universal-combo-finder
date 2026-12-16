import type {
  BrandSearchResponse,
  BrandsResponse,
  ComboResult,
  MobileToComboMatch,
  SearchMode,
  SearchResponse,
  SuggestItem,
} from './types';

const BRANDS_CACHE_KEY = 'ucf_brands_cache_v1';
const SEARCH_CACHE_KEY = 'ucf_recent_results_v1';
const COMBO_CACHE_KEY = 'ucf_cached_combos_v1';
const MODEL_CACHE_KEY = 'ucf_cached_models_v1';
const MAX_CACHED_ENTRIES = 80;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

export function hasOfflineCache(): boolean {
  const searches = readJson<Record<string, SearchResponse>>(SEARCH_CACHE_KEY, {});
  const combos = readJson<Record<string, ComboResult>>(COMBO_CACHE_KEY, {});
  return Object.keys(searches).length > 0 || Object.keys(combos).length > 0;
}

export function recordBrandsCache(brands: BrandsResponse): void {
  writeJson(BRANDS_CACHE_KEY, brands);
}

export function recordSearchCache(key: string, res: SearchResponse): void {
  const map = readJson<Record<string, SearchResponse>>(SEARCH_CACHE_KEY, {});
  const keys = Object.keys(map);
  if (keys.length >= MAX_CACHED_ENTRIES) {
    delete map[keys[0]];
  }
  map[key] = res;
  writeJson(SEARCH_CACHE_KEY, map);

  for (const c of res.comboMatches.slice(0, 10)) {
    recordComboCache(c);
  }
  for (const m of res.mobileMatches.slice(0, 10)) {
    recordModelCache(m);
  }
}

export function recordComboCache(combo: ComboResult): void {
  const map = readJson<Record<string, ComboResult>>(COMBO_CACHE_KEY, {});
  const keys = Object.keys(map);
  if (keys.length >= MAX_CACHED_ENTRIES) {
    delete map[keys[0]];
  }
  map[String(combo.id)] = combo;
  writeJson(COMBO_CACHE_KEY, map);
}

export function recordModelCache(model: MobileToComboMatch): void {
  const map = readJson<Record<string, MobileToComboMatch>>(MODEL_CACHE_KEY, {});
  const keys = Object.keys(map);
  if (keys.length >= MAX_CACHED_ENTRIES) {
    delete map[keys[0]];
  }
  map[String(model.mobileModelId)] = model;
  writeJson(MODEL_CACHE_KEY, map);
}

function compact(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function offlineGetBrands(): BrandsResponse | null {
  try {
    const raw = localStorage.getItem(BRANDS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as BrandsResponse) : null;
  } catch {
    return null;
  }
}

export function offlineSearchCombos(params: {
  q: string;
  mode: SearchMode;
  brand: string;
}): SearchResponse | null {
  const map = readJson<Record<string, SearchResponse>>(SEARCH_CACHE_KEY, {});
  const exactKey = `${params.q.trim().toLowerCase()}|${params.brand}`;
  for (const [k, v] of Object.entries(map)) {
    if (k.toLowerCase() === exactKey) return v;
  }

  const qLow = params.q.trim().toLowerCase();
  const qComp = compact(qLow);
  if (!qLow) return null;

  const combos = Object.values(readJson<Record<string, ComboResult>>(COMBO_CACHE_KEY, {}));
  const models = Object.values(readJson<Record<string, MobileToComboMatch>>(MODEL_CACHE_KEY, {}));

  const mobileMatches = models.filter((m) => {
    if (params.brand !== 'all' && m.brandName.toLowerCase() !== params.brand.toLowerCase()) {
      return false;
    }
    return m.modelName.toLowerCase().includes(qLow) || compact(`${m.brandName} ${m.modelName}`).includes(qComp);
  });

  const comboMatches = combos.filter((c) => {
    const nameMatch = c.comboName.toLowerCase().includes(qLow) || compact(c.comboName).includes(qComp);
    const modelMatch = c.compatibleModels.some(
      (m) => m.modelName.toLowerCase().includes(qLow) || compact(m.modelName).includes(qComp),
    );
    return nameMatch || modelMatch;
  });

  if (mobileMatches.length === 0 && comboMatches.length === 0) return null;
  return {
    query: params.q,
    mode: params.mode,
    brand: params.brand,
    totalCombos: comboMatches.length,
    tookMs: 1,
    mobileMatches,
    comboMatches,
    stats: { totalCombosInDb: 0, totalModelsInDb: 0, verifiedCombosInDb: 0 },
  };
}

export function offlineGetSuggestions(q: string, brand = 'all'): SuggestItem[] {
  const res = offlineSearchCombos({ q, mode: 'auto', brand });
  if (!res) return [];
  const items: SuggestItem[] = [];
  for (const m of res.mobileMatches.slice(0, 6)) {
    items.push({ kind: 'model', label: m.modelName, sublabel: m.brandName, query: m.modelName });
  }
  for (const c of res.comboMatches.slice(0, 3)) {
    items.push({ kind: 'combo', label: c.comboName, sublabel: `${c.totalCompatibleModels} models`, query: c.comboName });
  }
  return items.slice(0, 8);
}

export function offlineGetComboBySlug(idOrSlug: string): ComboResult | null {
  const map = readJson<Record<string, ComboResult>>(COMBO_CACHE_KEY, {});
  const trailing = idOrSlug.match(/(?:^|-)(\d+)$/)?.[1];
  if (trailing && map[trailing]) return map[trailing];
  const target = compact(idOrSlug);
  return Object.values(map).find((c) => compact(c.comboName) === target || compact(c.comboCode) === target) ?? null;
}

export function offlineGetModelBySlug(idOrSlug: string): MobileToComboMatch | null {
  const map = readJson<Record<string, MobileToComboMatch>>(MODEL_CACHE_KEY, {});
  const trailing = idOrSlug.match(/(?:^|-)(\d+)$/)?.[1];
  if (trailing && map[trailing]) return map[trailing];
  const target = compact(idOrSlug);
  return (
    Object.values(map).find(
      (m) => compact(m.modelName) === target || compact(`${m.brandName}${m.modelName}`) === target,
    ) ?? null
  );
}

export function offlineGetBrandBySlug(slug: string): BrandSearchResponse | null {
  const brands = offlineGetBrands();
  if (!brands) return null;
  const toSlug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
  let brandName: string | null = null;
  if (slug === 'other-brands' || slug === 'other') brandName = 'Other brands';
  else if (['redmi', 'xiaomi', 'mi', 'redmi-xiaomi-mi'].includes(slug)) brandName = 'Redmi / Xiaomi (Mi)';
  else {
    const found =
      brands.featured.find((b) => toSlug(b.brandName) === slug) ||
      brands.other.find((b) => toSlug(b.brandName) === slug);
    brandName = found?.brandName ?? null;
  }
  if (!brandName) return null;
  const res = offlineSearchCombos({ q: '', mode: 'combo', brand: brandName });
  return res ? { brandName, ...res } : null;
}
