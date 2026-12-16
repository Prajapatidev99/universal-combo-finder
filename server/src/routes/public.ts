import { Router, type NextFunction, type Request, type Response } from 'express';
import { checkDatabaseHealth } from '../db/pool.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { cleanWhitespace } from '../lib/validation.js';
import {
  getBrandFilters,
  getComboByIdOrSlug,
  getDbOverviewStats,
  getMobileModelByIdOrSlug,
  getSearchSuggestions,
  resolveBrandBySlug,
  searchUniversalCombos,
  type ComboResult,
  type MobileToComboMatch,
  type SearchMode,
  type SearchResponse,
} from '../services/searchService.js';
import { createPendingCorrection } from '../services/adminService.js';
import {
  recordComboView,
  recordModelView,
  recordSearchEvent,
} from '../services/analyticsService.js';

export const publicRouter = Router();

const SCRAPER_UA_RE =
  /(python-requests|python-urllib|urllib|aiohttp|httpx|scrapy|curl\/|wget\/|httrack|go-http-client|axios\/|postmanruntime|libwww-perl|mechanize|java\/|php\/|ruby)/i;

function antiScrapeGuard(req: Request, res: Response, next: NextFunction): void {
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua || SCRAPER_UA_RE.test(ua)) {
    res.status(403).json({ error: 'Automated bulk data extraction is prohibited.' });
    return;
  }
  next();
}

export function scrubCombo(c: ComboResult): ComboResult {
  return {
    ...c,
    source: '',
    compatibleModels: c.compatibleModels.map((m) => ({ ...m, source: '', aliases: '' })),
  };
}

export function scrubMobile(m: MobileToComboMatch): MobileToComboMatch {
  return {
    ...m,
    aliases: '',
    combos: m.combos.map((c) => ({
      ...c,
      source: '',
      otherCompatibleModels: c.otherCompatibleModels.map((x) => ({ ...x, source: '', aliases: '' })),
    })),
  };
}

export function scrubSearchResponse(r: SearchResponse): SearchResponse {
  return {
    ...r,
    mobileMatches: r.mobileMatches.map(scrubMobile),
    comboMatches: r.comboMatches.map(scrubCombo),
  };
}

const searchLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 90,
  message: 'Too many search requests. Please wait a moment and try again.',
});

const detailLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  message: 'Too many lookup requests. Please wait a moment and try again.',
});

const correctionLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 15,
  message: 'Too many correction submissions. Please try again later.',
});

publicRouter.get('/health', async (_req, res) => {
  const db = await checkDatabaseHealth();
  if (!db.ok) {
    console.error('[/api/health] DB check failed:', db.error);
    res.status(503).json({
      status: 'error',
      message: 'Unable to load results. Please try again.',
    });
    return;
  }
  const stats = await getDbOverviewStats();
  res.json({ status: 'ok', stats });
});

publicRouter.get('/brands', detailLimiter, antiScrapeGuard, async (_req, res) => {
  try {
    const brands = await getBrandFilters();
    res.json(brands);
  } catch (err) {
    console.error('[/api/brands]', err);
    res.status(500).json({ error: 'Unable to load results. Please try again.' });
  }
});

publicRouter.get('/search', searchLimiter, antiScrapeGuard, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const modeRaw = typeof req.query.mode === 'string' ? req.query.mode : 'auto';
    const mode: SearchMode =
      modeRaw === 'mobile' || modeRaw === 'combo' ? modeRaw : 'auto';
    const brand = typeof req.query.brand === 'string' ? req.query.brand : 'all';
    const verifiedOnly = req.query.verifiedOnly === 'true';
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
    const offsetRaw = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;

    if (!Number.isFinite(offsetRaw) || offsetRaw < 0 || offsetRaw > 100) {
      res.status(400).json({ error: 'Invalid search offset.' });
      return;
    }
    const limit = Math.min(Math.max(Number(limitRaw) || 25, 1), 25);
    const offset = Math.floor(offsetRaw);

    const result = await searchUniversalCombos({
      query: q,
      mode,
      brand,
      verifiedOnly,
      limit,
      offset,
    });
    if (offset === 0) {
      recordSearchEvent(q, result.comboMatches.length + result.mobileMatches.length);
    }
    res.json(scrubSearchResponse(result));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load results. Please try again.';
    const isValidation =
      message.includes('100 characters') ||
      message.includes('invalid characters') ||
      message.includes('Please enter');
    res.status(isValidation ? 400 : 500).json({
      error: isValidation ? message : 'Unable to load results. Please try again.',
    });
  }
});

publicRouter.get('/suggest', searchLimiter, antiScrapeGuard, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const brand = typeof req.query.brand === 'string' ? req.query.brand : 'all';
    const items = await getSearchSuggestions(q, brand);
    res.json({ items });
  } catch {
    res.json({ items: [] });
  }
});

publicRouter.get('/brands/:slug', detailLimiter, antiScrapeGuard, async (req, res) => {
  try {
    const brandName = await resolveBrandBySlug(req.params.slug);
    if (!brandName) {
      res.status(404).json({ error: 'Brand not found.' });
      return;
    }
    const result = await searchUniversalCombos({
      query: '',
      mode: 'combo',
      brand: brandName,
      verifiedOnly: false,
      limit: 40,
      offset: 0,
    });
    res.json({ brandName, ...scrubSearchResponse(result) });
  } catch (err) {
    console.error('[/api/brands/:slug]', err);
    res.status(500).json({ error: 'Unable to load results. Please try again.' });
  }
});

publicRouter.get('/models/:idOrSlug', detailLimiter, antiScrapeGuard, async (req, res) => {
  try {
    const model = await getMobileModelByIdOrSlug(req.params.idOrSlug);
    if (!model) {
      res.status(404).json({ error: 'No matching universal combo found.' });
      return;
    }
    recordModelView();
    res.json(scrubMobile(model));
  } catch (err) {
    console.error('[/api/models/:idOrSlug]', err);
    res.status(500).json({ error: 'Unable to load results. Please try again.' });
  }
});

publicRouter.get('/combos/:id', detailLimiter, antiScrapeGuard, async (req, res) => {
  const raw = (req.params.id || '').trim();
  if (!raw || raw.length > 140 || /[^a-zA-Z0-9\-_]/.test(raw)) {
    res.status(400).json({ error: 'Invalid combo identifier.' });
    return;
  }
  try {
    const combo = await getComboByIdOrSlug(raw);
    if (!combo) {
      res.status(404).json({ error: 'No matching universal combo found.' });
      return;
    }
    recordComboView();
    res.json(scrubCombo(combo));
  } catch (err) {
    console.error('[/api/combos/:id]', err);
    res.status(500).json({ error: 'Unable to load results. Please try again.' });
  }
});

publicRouter.post('/corrections', correctionLimiter, async (req, res) => {
  try {
    const { comboId, mobileModelId, correctionType, proposedData, notes } = req.body ?? {};
    const allowed = new Set([
      'add_model',
      'remove_model',
      'verify_record',
      'edit_combo',
      'report_duplicate',
      'other',
    ]);
    if (!allowed.has(correctionType)) {
      res.status(400).json({ error: 'Invalid correction type.' });
      return;
    }
    const parsedComboId =
      comboId !== undefined && comboId !== null ? Number(comboId) : null;
    const parsedModelId =
      mobileModelId !== undefined && mobileModelId !== null ? Number(mobileModelId) : null;
    if (
      (parsedComboId !== null && (!Number.isInteger(parsedComboId) || parsedComboId <= 0)) ||
      (parsedModelId !== null && (!Number.isInteger(parsedModelId) || parsedModelId <= 0))
    ) {
      res.status(400).json({ error: 'Invalid combo or model identifier.' });
      return;
    }
    const cleanNotes = typeof notes === 'string' ? cleanWhitespace(notes) : '';
    if (cleanNotes.length > 500) {
      res.status(400).json({ error: 'Notes must be 500 characters or fewer.' });
      return;
    }
    const serializedProposed =
      typeof proposedData === 'object' && proposedData !== null && !Array.isArray(proposedData)
        ? proposedData
        : {};
    if (JSON.stringify(serializedProposed).length > 2048) {
      res.status(400).json({ error: 'Correction payload is too large.' });
      return;
    }

    const created = await createPendingCorrection({
      comboId: parsedComboId,
      mobileModelId: parsedModelId,
      correctionType,
      proposedData: serializedProposed,
      notes: cleanNotes,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('[POST /api/corrections]', err);
    res.status(500).json({ error: 'Unable to submit correction right now.' });
  }
});
