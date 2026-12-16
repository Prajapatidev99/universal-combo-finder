import './lib/env.js';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSchema } from './db/init.js';
import { adminRouter } from './routes/admin.js';
import { publicRouter, scrubCombo, scrubMobile, scrubSearchResponse } from './routes/public.js';
import { seoRouter } from './routes/seo.js';
import {
  getBrandFilters,
  getComboByIdOrSlug,
  getMobileModelByIdOrSlug,
  resolveBrandBySlug,
  searchUniversalCombos,
  toSeoSlug,
} from './services/searchService.js';
import { recordPageView } from './services/analyticsService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.set('trust proxy', 1);
const port = Number(process.env.PORT || 4000);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    frameguard: { action: 'deny' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }),
);
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=(), usb=()');
  next();
});
app.use(compression());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : false,
    credentials: true,
  }),
);
// Tight 64kb JSON body limit globally; bulk /api/admin/import opts in to 10mb individually
app.use('/api/admin/import', express.json({ limit: '10mb' }));
app.use(express.json({ limit: '64kb' }));

app.use('/api', (_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  next();
});
app.use('/api/admin', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

app.use(seoRouter);
app.use('/api', publicRouter);
app.use('/api/admin', adminRouter);
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function injectPageSeo(
  html: string,
  meta: {
    title: string;
    description: string;
    canonicalUrl: string;
    baseUrl?: string;
    ogImageUrl?: string;
    robots?: string;
    rootHtml?: string;
    jsonLd?: Array<Record<string, unknown>>;
    preloadedData?: unknown;
  },
): string {
  let out = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtmlAttr(meta.title)}</title>`,
  );
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
  );
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(meta.canonicalUrl)}" />`,
  );
  if (meta.baseUrl) {
    out = out
      .replace('"url": "/"', `"url": "${escapeHtmlAttr(meta.baseUrl)}/"`)
      .replace('"target": "/?q={search_term_string}"', `"target": "${escapeHtmlAttr(meta.baseUrl)}/?q={search_term_string}"`);
  }
  if (meta.ogImageUrl) {
    out = out.replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${escapeHtmlAttr(meta.ogImageUrl)}" />`,
    );
  }
  if (meta.robots) {
    out = out.replace(
      /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="robots" content="${escapeHtmlAttr(meta.robots)}" />`,
    );
  }
  if (meta.jsonLd && meta.jsonLd.length > 0) {
    const scripts = meta.jsonLd
      .map(
        (doc) =>
          `<script type="application/ld+json">${JSON.stringify(doc).replace(/</g, '\\u003c')}</script>`,
      )
      .join('\n    ');
    out = out.replace('</head>', `    ${scripts}\n  </head>`);
  }
  if (meta.rootHtml) {
    out = out.replace('<div id="root"></div>', `<div id="root">${meta.rootHtml}</div>`);
  }
  if (meta.preloadedData !== undefined) {
    const safeJson = JSON.stringify(meta.preloadedData)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026');
    out = out.replace(
      '</body>',
      `    <script id="__PRELOADED_DATA__" type="application/json">${safeJson}</script>\n  </body>`,
    );
  }
  return out;
}

// Serve built React frontend in production when present
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  const indexHtmlPath = path.join(clientDist, 'index.html');
  const baseHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, 'utf8') : '';

  app.use(express.static(clientDist, { maxAge: '1d', index: false }));

  app.get('*', async (req, res) => {
    if (!baseHtml) {
      res.status(404).send('Frontend build not found.');
      return;
    }

    const baseUrl =
      process.env.PUBLIC_SITE_URL?.replace(/\/+$/, '') ||
      `${req.protocol}://${req.get('host') || `localhost:${port}`}`;
    const reqPath = req.path || '/';
    if (!reqPath.startsWith('/admin') && !path.extname(reqPath)) {
      recordPageView(req.headers['user-agent'], reqPath);
    }

    try {
      if (reqPath === '/terms') {
        res.send(
          injectPageSeo(baseHtml, {
            title: 'Terms & Conditions — UNIVERSAL COMBO FINDER',
            description: 'Terms and conditions for using Universal Combo Finder display compatibility reference.',
            canonicalUrl: `${baseUrl}/terms`,
          }),
        );
        return;
      }
      if (reqPath === '/privacy') {
        res.send(
          injectPageSeo(baseHtml, {
            title: 'Privacy Policy — UNIVERSAL COMBO FINDER',
            description: 'Privacy policy for Universal Combo Finder. No personal tracking or account profiling.',
            canonicalUrl: `${baseUrl}/privacy`,
          }),
        );
        return;
      }
      if (reqPath === '/disclaimer') {
        res.send(
          injectPageSeo(baseHtml, {
            title: 'Technician Disclaimer — UNIVERSAL COMBO FINDER',
            description: 'Hardware pinout, flex orientation, and technician verification disclaimer for universal display combos.',
            canonicalUrl: `${baseUrl}/disclaimer`,
          }),
        );
        return;
      }
      if (reqPath === '/about') {
        res.send(
          injectPageSeo(baseHtml, {
            title: 'About — UNIVERSAL COMBO FINDER',
            description: 'Fast universal mobile display combo compatibility database for mobile repair technicians.',
            canonicalUrl: `${baseUrl}/about`,
          }),
        );
        return;
      }
      if (reqPath.startsWith('/admin')) {
        res.send(
          injectPageSeo(baseHtml, {
            title: 'Admin Dashboard — UNIVERSAL COMBO FINDER',
            description: 'Universal Combo Finder administration.',
            canonicalUrl: `${baseUrl}/admin`,
            robots: 'noindex, nofollow',
          }),
        );
        return;
      }

      const brandMatch = reqPath.match(/^\/brand\/([a-zA-Z0-9\-_]+)$/);
      if (brandMatch) {
        const brandName = await resolveBrandBySlug(brandMatch[1]);
        if (brandName) {
          const brandSearch = await searchUniversalCombos({
            query: '',
            mode: 'combo',
            brand: brandName,
            verifiedOnly: false,
            limit: 60,
            offset: 0,
          });
          const linksHtml = brandSearch.comboMatches
            .map(
              (c) =>
                `<li><a href="/combo/${toSeoSlug(c.comboName)}-${c.id}">${escapeHtmlAttr(c.comboName)} (${c.totalCompatibleModels} compatible models)</a></li>`,
            )
            .join('');
          const rootHtml = `<main style="max-width:960px;margin:24px auto;padding:16px;font-family:sans-serif"><h1>${escapeHtmlAttr(brandName)} Universal Display Combo List</h1><p>${brandSearch.totalCombos} universal display combos supporting ${escapeHtmlAttr(brandName)} mobile models:</p><ul>${linksHtml}</ul></main>`;
          const canonicalUrl = `${baseUrl}/brand/${toSeoSlug(brandName)}`;
          res.send(
            injectPageSeo(baseHtml, {
              title: `${brandName} Universal Display Combo List (${brandSearch.totalCombos} Combos) — UNIVERSAL COMBO FINDER`,
              description: `Browse ${brandSearch.totalCombos} universal mobile display combos and compatible ${brandName} phone models.`,
              canonicalUrl,
              baseUrl,
              ogImageUrl: `${baseUrl}/og-image.svg`,
              rootHtml,
              preloadedData: {
                kind: 'brand',
                slug: brandMatch[1],
                payload: { brandName, ...scrubSearchResponse(brandSearch) },
              },
              jsonLd: [
                {
                  '@context': 'https://schema.org',
                  '@type': 'CollectionPage',
                  name: `${brandName} Universal Display Combo List`,
                  url: canonicalUrl,
                  numberOfItems: brandSearch.totalCombos,
                },
                {
                  '@context': 'https://schema.org',
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
                    { '@type': 'ListItem', position: 2, name: brandName, item: canonicalUrl },
                  ],
                },
              ],
            }),
          );
          return;
        }
      }

      const modelMatch = reqPath.match(/^\/model\/([a-zA-Z0-9\-_]+)$/);
      if (modelMatch) {
        const model = await getMobileModelByIdOrSlug(modelMatch[1]);
        if (model) {
          const comboNames = model.combos.map((c) => c.comboName).join(', ');
          const allModelsHtml = model.combos
            .flatMap((c) => c.otherCompatibleModels)
            .slice(0, 60)
            .map(
              (m) =>
                `<li><a href="/model/${toSeoSlug(m.modelName)}-${m.mobileModelId}">${escapeHtmlAttr(m.brandName)} ${escapeHtmlAttr(m.modelName)}</a></li>`,
            )
            .join('');
          const rootHtml = `<main style="max-width:960px;margin:24px auto;padding:16px;font-family:sans-serif"><h1>${escapeHtmlAttr(model.modelName)} Compatible Universal Display Combo</h1><p>Compatible Universal Combo: ${escapeHtmlAttr(comboNames)}</p><ul>${allModelsHtml}</ul></main>`;
          const canonicalUrl = `${baseUrl}/model/${toSeoSlug(model.modelName)}-${model.mobileModelId}`;
          const firstCombo = model.combos[0];
          const peerSample = firstCombo
            ? firstCombo.otherCompatibleModels
                .slice(0, 8)
                .map((m) => m.modelName)
                .join(', ')
            : '';
          res.send(
            injectPageSeo(baseHtml, {
              title: `${model.modelName} Universal Display Combo (${comboNames}) — UNIVERSAL COMBO FINDER`,
              description: `${model.brandName} ${model.modelName} uses universal display combo ${comboNames}. View all compatible phone models instantly.`,
              canonicalUrl,
              baseUrl,
              ogImageUrl: `${baseUrl}/og-image.svg`,
              rootHtml,
              preloadedData: {
                kind: 'model',
                slug: modelMatch[1],
                payload: scrubMobile(model),
              },
              jsonLd: [
                {
                  '@context': 'https://schema.org',
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: model.brandName,
                      item: `${baseUrl}/brand/${toSeoSlug(model.brandName)}`,
                    },
                    { '@type': 'ListItem', position: 3, name: model.modelName, item: canonicalUrl },
                  ],
                },
                {
                  '@context': 'https://schema.org',
                  '@type': 'FAQPage',
                  mainEntity: [
                    {
                      '@type': 'Question',
                      name: `Which universal display combo fits ${model.modelName}?`,
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: `${model.modelName} matches universal display combo ${comboNames}${peerSample ? ` and shares compatibility with models including ${peerSample}` : ''}.`,
                      },
                    },
                  ],
                },
              ],
            }),
          );
          return;
        }
      }

      const comboMatch = reqPath.match(/^\/combo\/([a-zA-Z0-9\-_]+)$/);
      if (comboMatch) {
        const combo = await getComboByIdOrSlug(comboMatch[1]);
        if (combo) {
          const sampleModels = combo.compatibleModels
            .slice(0, 6)
            .map((m) => m.modelName)
            .join(', ');
          const listItemsHtml = combo.compatibleModels
            .map(
              (m) =>
                `<li><a href="/model/${toSeoSlug(m.modelName)}-${m.mobileModelId}">${escapeHtmlAttr(m.brandName)} ${escapeHtmlAttr(m.modelName)}</a></li>`,
            )
            .join('');
          const rootHtml = `<main style="max-width:960px;margin:24px auto;padding:16px;font-family:sans-serif"><h1>${escapeHtmlAttr(combo.comboName)} Universal Display Combo</h1><p>Compatible with ${combo.totalCompatibleModels} mobile models:</p><ul>${listItemsHtml}</ul></main>`;
          const canonicalUrl = `${baseUrl}/combo/${toSeoSlug(combo.comboName)}-${combo.id}`;
          res.send(
            injectPageSeo(baseHtml, {
              title: `${combo.comboName} Universal Display Combo (${combo.totalCompatibleModels} Compatible Models) — UNIVERSAL COMBO FINDER`,
              description: `${combo.comboName} universal mobile display combo supports ${combo.totalCompatibleModels} models including ${sampleModels}.`,
              canonicalUrl,
              baseUrl,
              ogImageUrl: `${baseUrl}/og-image.svg`,
              rootHtml,
              preloadedData: {
                kind: 'combo',
                slug: comboMatch[1],
                payload: scrubCombo(combo),
              },
              jsonLd: [
                {
                  '@context': 'https://schema.org',
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
                    { '@type': 'ListItem', position: 2, name: combo.comboName, item: canonicalUrl },
                  ],
                },
                {
                  '@context': 'https://schema.org',
                  '@type': 'FAQPage',
                  mainEntity: [
                    {
                      '@type': 'Question',
                      name: `Which phone models are compatible with ${combo.comboName} universal display combo?`,
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: `${combo.comboName} supports ${combo.totalCompatibleModels} mobile models including ${sampleModels || combo.comboName}.`,
                      },
                    },
                  ],
                },
              ],
            }),
          );
          return;
        }
      }

      if (reqPath === '/') {
        const brands = await getBrandFilters();
        const brandLinksHtml = brands.featured
          .map(
            (b) =>
              `<a href="/brand/${toSeoSlug(b.brandName)}" style="margin-right:10px">${escapeHtmlAttr(b.brandName)} (${b.comboCount})</a>`,
          )
          .join('');
        const homeRootHtml = `<main style="max-width:960px;margin:24px auto;padding:16px;font-family:sans-serif"><h1>UNIVERSAL COMBO FINDER</h1><p>Find universal mobile display combos and compatible phone models instantly.</p><nav>${brandLinksHtml}</nav></main>`;
        res.send(
          injectPageSeo(baseHtml, {
            title: 'UNIVERSAL COMBO FINDER — Universal Mobile Display Combo Compatibility List',
            description:
              'Find universal mobile display combos and compatible phone models instantly. Search 860+ universal display combos and 4,500+ smartphone models.',
            canonicalUrl: `${baseUrl}/`,
            baseUrl,
            ogImageUrl: `${baseUrl}/og-image.svg`,
            rootHtml: homeRootHtml,
          }),
        );
        return;
      }
    } catch {
      // Fall back safely to default index.html
    }

    res.send(
      injectPageSeo(baseHtml, {
        title: 'UNIVERSAL COMBO FINDER — Universal Mobile Display Combo Compatibility List',
        description:
          'Find universal mobile display combos and compatible phone models instantly. Search 860+ universal display combos and 4,400+ smartphone models.',
        canonicalUrl: `${baseUrl}/`,
        ogImageUrl: `${baseUrl}/og-image.svg`,
      }),
    );
  });
}

async function start() {
  if (!process.env.ADMIN_PASSWORD) {
    console.warn(
      '[security] ADMIN_PASSWORD is not configured. Admin login is disabled until ADMIN_PASSWORD is set in server/.env.',
    );
  }
  try {
    await initSchema();
  } catch (err) {
    console.warn(
      '[server] Warning: PostgreSQL schema initialization failed at startup (check DATABASE_URL):',
      err instanceof Error ? err.message : err,
    );
  }

  app.listen(port, () => {
    console.log(`Universal Combo Finder API listening on http://localhost:${port}`);
  });
}

start();
