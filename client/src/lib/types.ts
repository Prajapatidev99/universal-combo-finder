export type VerificationStatus = 'verified' | 'unverified' | 'pending_correction';
export type SearchMode = 'auto' | 'mobile' | 'combo';

export interface CompatibleModelItem {
  compatibilityId: number;
  mobileModelId: number;
  brandName: string;
  modelName: string;
  modelNumber: string;
  aliases: string;
  verificationStatus: VerificationStatus;
  source: string;
}

export interface ComboResult {
  id: number;
  comboName: string;
  comboCode: string;
  description: string;
  verificationStatus: VerificationStatus;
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
    verificationStatus: VerificationStatus;
    linkVerificationStatus: VerificationStatus;
    source: string;
    totalCompatibleModels: number;
    otherCompatibleModels: CompatibleModelItem[];
  }>;
}

export interface BrandFilterItem {
  brandName: string;
  modelCount: number;
  comboCount: number;
}

export interface BrandsResponse {
  featured: BrandFilterItem[];
  other: BrandFilterItem[];
  otherCombinedCount: number;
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

export interface BrandSearchResponse extends SearchResponse {
  brandName: string;
}

export interface SuggestItem {
  kind: 'model' | 'combo';
  label: string;
  sublabel: string;
  query: string;
}

export interface OfflineIndexPayload {
  version: string;
  brands: BrandsResponse;
  combos: Array<[number, string, string, string]>;
  models: Array<[number, string, string, string, string]>;
  links: Array<[number, number]>;
}

export interface AdminComboRow {
  id: number;
  combo_name: string;
  combo_code: string;
  description: string;
  verification_status: VerificationStatus;
  source: string;
  model_count: number;
  updated_at: string;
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
  errors: Array<{
    file: string;
    row: number;
    reason: string;
  }>;
}

export interface PendingCorrectionRow {
  id: number;
  combo_id: number | null;
  mobile_model_id: number | null;
  combo_name: string | null;
  combo_code: string | null;
  model_name: string | null;
  correction_type: string;
  proposed_data: Record<string, unknown>;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface DailyAnalyticsRow {
  day: string;
  pageViews: number;
  searchRequests: number;
  zeroResultSearches: number;
  comboViews: number;
  modelViews: number;
}

export interface AdminAnalyticsOverview {
  summary: {
    today: Omit<DailyAnalyticsRow, 'day'>;
    last7Days: Omit<DailyAnalyticsRow, 'day'>;
    allTime: Omit<DailyAnalyticsRow, 'day'>;
  };
  daily: DailyAnalyticsRow[];
  topQueries: Array<{
    query: string;
    searchCount: number;
    lastResultCount: number;
    lastSearchedAt: string;
  }>;
  zeroResultQueries: Array<{
    query: string;
    zeroResultCount: number;
    searchCount: number;
    lastSearchedAt: string;
  }>;
  serverCapacity: {
    uptimeSeconds: number;
    memoryRssMb: number;
    heapUsedMb: number;
    pgPoolTotal: number;
    pgPoolIdle: number;
    pgPoolWaiting: number;
    pgPoolMax: number;
    databaseSizeMb: number;
    totalCombos: number;
    totalModels: number;
    totalLinks: number;
    pendingCorrections: number;
    statusLevel: 'healthy' | 'watch' | 'scale';
    scaleHints: string[];
  };
}
