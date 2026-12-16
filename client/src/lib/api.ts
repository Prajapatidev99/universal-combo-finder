import {
  offlineGetBrandBySlug,
  offlineGetBrands,
  offlineGetComboBySlug,
  offlineGetModelBySlug,
  offlineGetSuggestions,
  offlineSearchCombos,
  recordBrandsCache,
  recordComboCache,
  recordModelCache,
  recordSearchCache,
} from './offlineIndex';
import type {
  AdminAnalyticsOverview,
  AdminComboRow,
  BrandSearchResponse,
  BrandsResponse,
  ComboResult,
  ImportReport,
  MobileToComboMatch,
  PendingCorrectionRow,
  SearchMode,
  SearchResponse,
  SuggestItem,
  VerificationStatus,
} from './types';

export function toSeoSlug(text: string): string {
  return (
    (text || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

const searchCache = new Map<string, { data: SearchResponse; ts: number }>();
const CACHE_TTL_MS = 30_000;

export function clearClientSearchCache(): void {
  searchCache.clear();
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error('Unable to load results. Please try again.');
  }
  if (!res.ok) {
    const errMsg =
      (data as { error?: string; message?: string } | null)?.error ||
      (data as { message?: string } | null)?.message ||
      'Unable to load results. Please try again.';
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchBrands(): Promise<BrandsResponse> {
  try {
    const res = await fetch('/api/brands');
    const data = await parseJsonResponse<BrandsResponse>(res);
    recordBrandsCache(data);
    return data;
  } catch (err) {
    const offline = offlineGetBrands();
    if (offline) return offline;
    throw err;
  }
}

export async function fetchSuggestions(
  q: string,
  brand: string,
  signal?: AbortSignal,
): Promise<SuggestItem[]> {
  try {
    const qs = new URLSearchParams({ q, brand });
    const res = await fetch(`/api/suggest?${qs.toString()}`, { signal });
    if (!res.ok) return offlineGetSuggestions(q, brand);
    const data = (await res.json()) as { items?: SuggestItem[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    if (signal?.aborted) return [];
    return offlineGetSuggestions(q, brand);
  }
}

export async function searchCombos(
  params: {
    q: string;
    mode: SearchMode;
    brand: string;
    verifiedOnly: boolean;
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const qs = new URLSearchParams({
    q: params.q,
    mode: params.mode,
    brand: params.brand,
    verifiedOnly: String(params.verifiedOnly),
    limit: String(params.limit ?? 25),
    offset: String(params.offset ?? 0),
  });
  const cacheKey = qs.toString();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const res = await fetch(`/api/search?${cacheKey}`, { signal });
    const data = await parseJsonResponse<SearchResponse>(res);
    searchCache.set(cacheKey, { data, ts: Date.now() });
    recordSearchCache(`${params.q.trim().toLowerCase()}|${params.brand}`, data);
    return data;
  } catch (err) {
    if (signal?.aborted) throw err;
    const offline = offlineSearchCombos(params);
    if (offline) return offline;
    throw err;
  }
}

export async function fetchComboById(id: number): Promise<ComboResult> {
  try {
    const res = await fetch(`/api/combos/${id}`);
    const data = await parseJsonResponse<ComboResult>(res);
    recordComboCache(data);
    return data;
  } catch (err) {
    const offline = offlineGetComboBySlug(String(id));
    if (offline) return offline;
    throw err;
  }
}

export async function fetchComboBySlug(idOrSlug: string): Promise<ComboResult> {
  try {
    const res = await fetch(`/api/combos/${encodeURIComponent(idOrSlug)}`);
    const data = await parseJsonResponse<ComboResult>(res);
    recordComboCache(data);
    return data;
  } catch (err) {
    const offline = offlineGetComboBySlug(idOrSlug);
    if (offline) return offline;
    throw err;
  }
}

export async function fetchModelBySlug(idOrSlug: string): Promise<MobileToComboMatch> {
  try {
    const res = await fetch(`/api/models/${encodeURIComponent(idOrSlug)}`);
    const data = await parseJsonResponse<MobileToComboMatch>(res);
    recordModelCache(data);
    return data;
  } catch (err) {
    const offline = offlineGetModelBySlug(idOrSlug);
    if (offline) return offline;
    throw err;
  }
}

export async function fetchBrandBySlug(slug: string): Promise<BrandSearchResponse> {
  try {
    const res = await fetch(`/api/brands/${encodeURIComponent(slug)}`);
    const data = await parseJsonResponse<BrandSearchResponse>(res);
    recordSearchCache(`|${data.brandName}`, data);
    return data;
  } catch (err) {
    const offline = offlineGetBrandBySlug(slug);
    if (offline) return offline;
    throw err;
  }
}

export async function submitCorrection(payload: {
  comboId?: number | null;
  mobileModelId?: number | null;
  correctionType: 'add_model' | 'remove_model' | 'verify_record' | 'edit_combo' | 'report_duplicate' | 'other';
  proposedData?: Record<string, unknown>;
  notes: string;
}): Promise<void> {
  const res = await fetch('/api/corrections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await parseJsonResponse(res);
}

// --- Admin API ---

function adminHeaders(token: string, extra?: Record<string, string>) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function adminLogin(password: string): Promise<{ token: string; expiresAt: number }> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonResponse(res);
}

export async function adminGetAnalytics(token: string, days = 14) {
  const res = await fetch(`/api/admin/analytics?days=${encodeURIComponent(String(days))}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<AdminAnalyticsOverview>(res);
}

export async function adminListCombos(token: string, search = '', limit = 50, offset = 0) {
  const qs = new URLSearchParams({ search, limit: String(limit), offset: String(offset) });
  const res = await fetch(`/api/admin/combos?${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{ items: AdminComboRow[]; total: number }>(res);
}

export async function adminCreateCombo(
  token: string,
  payload: {
    comboName: string;
    comboCode: string;
    description: string;
    verificationStatus: VerificationStatus;
    source: string;
  },
) {
  const res = await fetch('/api/admin/combos', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload),
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminUpdateCombo(
  token: string,
  id: number,
  payload: {
    comboName: string;
    comboCode: string;
    description: string;
    verificationStatus: VerificationStatus;
    source: string;
  },
) {
  const res = await fetch(`/api/admin/combos/${id}`, {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(payload),
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminDeleteCombo(token: string, id: number) {
  const res = await fetch(`/api/admin/combos/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminAddCompatibleModel(
  token: string,
  comboId: number,
  payload: {
    brandName: string;
    modelName: string;
    modelNumber: string;
    aliases: string;
    verificationStatus: VerificationStatus;
    source: string;
  },
) {
  const res = await fetch(`/api/admin/combos/${comboId}/models`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload),
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminRemoveCompatibility(token: string, compatibilityId: number) {
  const res = await fetch(`/api/admin/compatibility/${compatibilityId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminVerifyTarget(
  token: string,
  target: 'combo' | 'compatibility',
  id: number,
  verificationStatus: VerificationStatus,
) {
  const endpoint =
    target === 'combo' ? `/api/admin/combos/${id}/verify` : `/api/admin/compatibility/${id}/verify`;
  const res = await fetch(endpoint, {
    method: 'PATCH',
    headers: adminHeaders(token),
    body: JSON.stringify({ verificationStatus }),
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminListBrands(token: string) {
  const res = await fetch('/api/admin/brands', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<Array<{ id: number; brand_name: string; model_count: number; combo_count: number }>>(res);
}

export async function adminCreateBrand(token: string, brandName: string) {
  const res = await fetch('/api/admin/brands', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ brandName }),
  });
  return parseJsonResponse(res);
}

export async function adminRenameBrand(token: string, id: number, brandName: string) {
  const res = await fetch(`/api/admin/brands/${id}`, {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify({ brandName }),
  });
  clearClientSearchCache();
  return parseJsonResponse(res);
}

export async function adminDeleteBrand(token: string, id: number) {
  const res = await fetch(`/api/admin/brands/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse(res);
}

export async function adminDetectDuplicates(token: string) {
  const res = await fetch('/api/admin/duplicates', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<{
    duplicateCombos: Array<{ compact_key: string; count: number; entries: Array<{ id: number; comboName: string; comboCode: string }> }>;
    duplicateModels: Array<{ brand_name: string; compact_key: string; count: number; entries: Array<{ id: number; modelName: string; modelNumber: string }> }>;
    overlappingCombos: Array<{
      shared_models: number;
      combo_a_id: number;
      combo_a_name: string;
      combo_a_code: string;
      combo_a_models: number;
      combo_b_id: number;
      combo_b_name: string;
      combo_b_code: string;
      combo_b_models: number;
    }>;
  }>(res);
}

export async function adminMergeCombos(
  token: string,
  sourceComboId: number,
  targetComboId: number,
) {
  const res = await fetch('/api/admin/combos/merge', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ sourceComboId, targetComboId }),
  });
  clearClientSearchCache();
  return parseJsonResponse<{ sourceComboId: number; targetComboId: number; movedLinks: number }>(res);
}

export async function adminListCorrections(token: string, status = 'pending') {
  const res = await fetch(`/api/admin/corrections?status=${encodeURIComponent(status)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<PendingCorrectionRow[]>(res);
}

export async function adminResolveCorrection(token: string, id: number, status: 'approved' | 'rejected') {
  const res = await fetch(`/api/admin/corrections/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(token),
    body: JSON.stringify({ status }),
  });
  return parseJsonResponse(res);
}

export async function adminBulkImport(
  token: string,
  payload: { format: 'csv' | 'json'; csvKind?: 'flat' | 'combos' | 'models' | 'compatibility'; content: string },
) {
  const res = await fetch('/api/admin/import', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload),
  });
  clearClientSearchCache();
  return parseJsonResponse<ImportReport>(res);
}

export async function adminGetImportReport(token: string) {
  const res = await fetch('/api/admin/import-report', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonResponse<ImportReport>(res);
}

export async function adminDownloadExport(token: string, format: 'json' | 'csv') {
  const res = await fetch(`/api/admin/export?format=${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Export failed.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    format === 'csv'
      ? 'universal_combo_compatibility_export.csv'
      : 'universal_combo_database_export.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
