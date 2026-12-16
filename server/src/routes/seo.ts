import { Router } from 'express';
import { pool } from '../db/pool.js';
import { appCache } from '../lib/cache.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { getBrandFilters, toSeoSlug } from '../services/searchService.js';

export const seoRouter = Router();

const sitemapLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Too many sitemap requests.',
});

function getBaseUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const configured = process.env.PUBLIC_SITE_URL?.replace(/\/+$/, '');
  if (configured) return configured;
  const host = req.get('host') || 'localhost:4000';
  return `${req.protocol}://${host}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

seoRouter.get('/robots.txt', (req, res) => {
  const base = getBaseUrl(req);
  res.type('text/plain; charset=utf-8');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /api/',
      'Disallow: /api/admin/',
      '',
      `Sitemap: ${base}/sitemap.xml`,
    ].join('\n'),
  );
});

seoRouter.get('/sitemap.xml', sitemapLimiter, async (req, res) => {
  const base = getBaseUrl(req);
  const cacheKey = `seo:sitemap:${base}`;
  const cached = appCache.get<string>(cacheKey);
  if (cached) {
    res.type('application/xml; charset=utf-8').send(cached);
    return;
  }

  try {
    const [comboRes, modelRes, brandsData] = await Promise.all([
      pool.query<{ id: number; combo_name: string; updated_at: Date }>(
        `SELECT id, combo_name, updated_at FROM universal_combos ORDER BY id ASC`,
      ),
      pool.query<{ id: number; model_name: string }>(
        `SELECT id, model_name FROM mobile_models ORDER BY id ASC`,
      ),
      getBrandFilters(),
    ]);

    const staticRoutes = [
      { loc: '/', changefreq: 'daily', priority: '1.0' },
      { loc: '/about', changefreq: 'weekly', priority: '0.7' },
      { loc: '/terms', changefreq: 'monthly', priority: '0.4' },
      { loc: '/privacy', changefreq: 'monthly', priority: '0.4' },
      { loc: '/disclaimer', changefreq: 'monthly', priority: '0.4' },
    ];

    const urlEntries: string[] = [];
    for (const r of staticRoutes) {
      urlEntries.push(
        `  <url><loc>${escapeXml(base + r.loc)}</loc><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`,
      );
    }

    for (const b of brandsData.featured) {
      urlEntries.push(
        `  <url><loc>${escapeXml(`${base}/brand/${toSeoSlug(b.brandName)}`)}</loc><changefreq>weekly</changefreq><priority>0.85</priority></url>`,
      );
    }
    if (brandsData.otherCombinedCount > 0) {
      urlEntries.push(
        `  <url><loc>${escapeXml(`${base}/brand/other-brands`)}</loc><changefreq>weekly</changefreq><priority>0.75</priority></url>`,
      );
    }

    for (const row of comboRes.rows) {
      const lastmod = new Date(row.updated_at).toISOString().split('T')[0];
      const slug = `${toSeoSlug(row.combo_name)}-${row.id}`;
      urlEntries.push(
        `  <url><loc>${escapeXml(`${base}/combo/${slug}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
      );
    }

    for (const m of modelRes.rows) {
      const slug = `${toSeoSlug(m.model_name)}-${m.id}`;
      urlEntries.push(
        `  <url><loc>${escapeXml(`${base}/model/${slug}`)}</loc><changefreq>weekly</changefreq><priority>0.75</priority></url>`,
      );
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>\n`;
    appCache.set(cacheKey, xml, 300_000);
    res.type('application/xml; charset=utf-8').send(xml);
  } catch (err) {
    console.error('[/sitemap.xml]', err);
    res.status(500).type('text/plain').send('Unable to generate sitemap.');
  }
});
