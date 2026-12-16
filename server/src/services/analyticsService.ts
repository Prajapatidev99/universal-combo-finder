import { pool } from '../db/pool.js';
import { cleanWhitespace } from '../lib/validation.js';

const BOT_UA_RE =
  /(bot|crawler|spider|slurp|googlebot|bingbot|yandex|duckduckbot|baiduspider|facebookexternalhit|twitterbot|whatsapp|telegrambot|curl\/|wget\/|python-requests|scrapy|uptime|healthcheck|headless)/i;

/** Records a non-bot public page view in analytics_daily without blocking the HTTP response. */
export function recordPageView(userAgent: unknown, reqPath: string): void {
  const ua = typeof userAgent === 'string' ? userAgent.trim() : '';
  if (!ua || BOT_UA_RE.test(ua)) return;
  if (reqPath.startsWith('/admin') || reqPath.startsWith('/api')) return;

  void pool
    .query(
      `INSERT INTO analytics_daily (day, page_views)
       VALUES (CURRENT_DATE, 1)
       ON CONFLICT (day) DO UPDATE
         SET page_views = analytics_daily.page_views + 1`,
    )
    .catch(() => {});
}

/** Records a public search term and whether it matched any combos/models without blocking search. */
export function recordSearchEvent(rawQuery: string, totalMatches: number): void {
  const cleaned = cleanWhitespace(rawQuery).slice(0, 80);
  if (cleaned.length < 2) return;
  const normalized = cleaned.toLowerCase();
  const isZero = totalMatches <= 0 ? 1 : 0;

  void pool
    .query(
      `INSERT INTO analytics_daily (day, search_requests, zero_result_searches)
       VALUES (CURRENT_DATE, 1, $1)
       ON CONFLICT (day) DO UPDATE
         SET search_requests = analytics_daily.search_requests + 1,
             zero_result_searches = analytics_daily.zero_result_searches + $1`,
      [isZero],
    )
    .catch(() => {});

  void pool
    .query(
      `INSERT INTO search_query_stats (
         normalized_query, display_query, search_count, zero_result_count, last_result_count, last_searched_at
       )
       VALUES ($1, $2, 1, $3, $4, NOW())
       ON CONFLICT (normalized_query) DO UPDATE
         SET display_query = EXCLUDED.display_query,
             search_count = search_query_stats.search_count + 1,
             zero_result_count = search_query_stats.zero_result_count + $3,
             last_result_count = $4,
             last_searched_at = NOW()`,
      [normalized, cleaned, isZero, Math.max(0, totalMatches)],
    )
    .catch(() => {});
}

/** Increments combo detail view counter asynchronously. */
export function recordComboView(): void {
  void pool
    .query(
      `INSERT INTO analytics_daily (day, combo_views)
       VALUES (CURRENT_DATE, 1)
       ON CONFLICT (day) DO UPDATE
         SET combo_views = analytics_daily.combo_views + 1`,
    )
    .catch(() => {});
}

/** Increments model detail view counter asynchronously. */
export function recordModelView(): void {
  void pool
    .query(
      `INSERT INTO analytics_daily (day, model_views)
       VALUES (CURRENT_DATE, 1)
       ON CONFLICT (day) DO UPDATE
         SET model_views = analytics_daily.model_views + 1`,
    )
    .catch(() => {});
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

/** Aggregates daily visits, top searches, missing-model queries, and live DB/server headroom. */
export async function getAdminAnalyticsOverview(days = 14): Promise<AdminAnalyticsOverview> {
  const safeDays = Math.min(Math.max(Math.floor(days) || 14, 1), 30);

  const [dailyRes, summaryRes, topRes, zeroRes, dbStatsRes] = await Promise.all([
    pool.query<{
      day: string;
      page_views: number;
      search_requests: number;
      zero_result_searches: number;
      combo_views: number;
      model_views: number;
    }>(
      `SELECT TO_CHAR(day, 'YYYY-MM-DD') AS day,
              page_views,
              search_requests,
              zero_result_searches,
              combo_views,
              model_views
       FROM analytics_daily
       WHERE day >= CURRENT_DATE - ($1::int - 1)
       ORDER BY day DESC`,
      [safeDays],
    ),
    pool.query<{
      bucket: 'today' | 'last7' | 'all';
      page_views: string;
      search_requests: string;
      zero_result_searches: string;
      combo_views: string;
      model_views: string;
    }>(
      `SELECT 'today' AS bucket,
              COALESCE(SUM(page_views), 0) AS page_views,
              COALESCE(SUM(search_requests), 0) AS search_requests,
              COALESCE(SUM(zero_result_searches), 0) AS zero_result_searches,
              COALESCE(SUM(combo_views), 0) AS combo_views,
              COALESCE(SUM(model_views), 0) AS model_views
       FROM analytics_daily
       WHERE day = CURRENT_DATE
       UNION ALL
       SELECT 'last7' AS bucket,
              COALESCE(SUM(page_views), 0),
              COALESCE(SUM(search_requests), 0),
              COALESCE(SUM(zero_result_searches), 0),
              COALESCE(SUM(combo_views), 0),
              COALESCE(SUM(model_views), 0)
       FROM analytics_daily
       WHERE day >= CURRENT_DATE - 6
       UNION ALL
       SELECT 'all' AS bucket,
              COALESCE(SUM(page_views), 0),
              COALESCE(SUM(search_requests), 0),
              COALESCE(SUM(zero_result_searches), 0),
              COALESCE(SUM(combo_views), 0),
              COALESCE(SUM(model_views), 0)
       FROM analytics_daily`,
    ),
    pool.query<{
      display_query: string;
      search_count: number;
      last_result_count: number;
      last_searched_at: string;
    }>(
      `SELECT display_query, search_count, last_result_count, last_searched_at::text
       FROM search_query_stats
       ORDER BY search_count DESC, last_searched_at DESC
       LIMIT 15`,
    ),
    pool.query<{
      display_query: string;
      zero_result_count: number;
      search_count: number;
      last_searched_at: string;
    }>(
      `SELECT display_query, zero_result_count, search_count, last_searched_at::text
       FROM search_query_stats
       WHERE zero_result_count > 0
       ORDER BY zero_result_count DESC, last_searched_at DESC
       LIMIT 15`,
    ),
    pool.query<{
      db_bytes: string;
      combos_count: string;
      models_count: string;
      links_count: string;
      pending_count: string;
    }>(
      `SELECT pg_database_size(current_database())::text AS db_bytes,
              (SELECT COUNT(*) FROM universal_combos)::text AS combos_count,
              (SELECT COUNT(*) FROM mobile_models)::text AS models_count,
              (SELECT COUNT(*) FROM combo_compatibility)::text AS links_count,
              (SELECT COUNT(*) FROM pending_corrections WHERE status = 'pending')::text AS pending_count`,
    ),
  ]);

  const emptyBucket = {
    pageViews: 0,
    searchRequests: 0,
    zeroResultSearches: 0,
    comboViews: 0,
    modelViews: 0,
  };
  const summary = {
    today: { ...emptyBucket },
    last7Days: { ...emptyBucket },
    allTime: { ...emptyBucket },
  };
  for (const row of summaryRes.rows) {
    const val = {
      pageViews: Number(row.page_views) || 0,
      searchRequests: Number(row.search_requests) || 0,
      zeroResultSearches: Number(row.zero_result_searches) || 0,
      comboViews: Number(row.combo_views) || 0,
      modelViews: Number(row.model_views) || 0,
    };
    if (row.bucket === 'today') summary.today = val;
    else if (row.bucket === 'last7') summary.last7Days = val;
    else summary.allTime = val;
  }

  const mem = process.memoryUsage();
  const memoryRssMb = Math.round((mem.rss / (1024 * 1024)) * 10) / 10;
  const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10;
  const pgPoolMax = Number(process.env.PG_POOL_MAX || 20);
  const pgPoolTotal = pool.totalCount;
  const pgPoolIdle = pool.idleCount;
  const pgPoolWaiting = pool.waitingCount;
  const dbRow = dbStatsRes.rows[0];
  const databaseSizeMb = Math.round((Number(dbRow?.db_bytes || 0) / (1024 * 1024)) * 10) / 10;

  const scaleHints: string[] = [];
  let statusLevel: 'healthy' | 'watch' | 'scale' = 'healthy';

  if (pgPoolWaiting > 0) {
    statusLevel = 'scale';
    scaleHints.push(
      `${pgPoolWaiting} PostgreSQL queries waiting on pool — increase PG_POOL_MAX or upgrade DB tier.`,
    );
  } else if (pgPoolTotal >= Math.floor(pgPoolMax * 0.75)) {
    statusLevel = 'watch';
    scaleHints.push('PostgreSQL pool utilization is above 75% — monitor query latency during peak load.');
  }

  if (memoryRssMb > 420) {
    statusLevel = 'scale';
    scaleHints.push(`Process memory (${memoryRssMb} MB RSS) is high for 512 MB containers — upgrade server RAM.`);
  } else if (memoryRssMb > 320) {
    if (statusLevel === 'healthy') statusLevel = 'watch';
    scaleHints.push(`Process memory at ${memoryRssMb} MB RSS — approaching 512 MB starter container headroom.`);
  }

  if (databaseSizeMb > 800) {
    if (statusLevel === 'healthy') statusLevel = 'watch';
    scaleHints.push(`Database size is ${databaseSizeMb} MB — verify storage quota on managed PostgreSQL plan.`);
  }

  if (scaleHints.length === 0) {
    scaleHints.push('Server RAM, connection pool, and database storage are all well within healthy limits.');
  }

  return {
    summary,
    daily: dailyRes.rows.map((r) => ({
      day: r.day,
      pageViews: r.page_views,
      searchRequests: r.search_requests,
      zeroResultSearches: r.zero_result_searches,
      comboViews: r.combo_views,
      modelViews: r.model_views,
    })),
    topQueries: topRes.rows.map((r) => ({
      query: r.display_query,
      searchCount: r.search_count,
      lastResultCount: r.last_result_count,
      lastSearchedAt: r.last_searched_at,
    })),
    zeroResultQueries: zeroRes.rows.map((r) => ({
      query: r.display_query,
      zeroResultCount: r.zero_result_count,
      searchCount: r.search_count,
      lastSearchedAt: r.last_searched_at,
    })),
    serverCapacity: {
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb,
      heapUsedMb,
      pgPoolTotal,
      pgPoolIdle,
      pgPoolWaiting,
      pgPoolMax,
      databaseSizeMb,
      totalCombos: Number(dbRow?.combos_count || 0),
      totalModels: Number(dbRow?.models_count || 0),
      totalLinks: Number(dbRow?.links_count || 0),
      pendingCorrections: Number(dbRow?.pending_count || 0),
      statusLevel,
      scaleHints,
    },
  };
}
