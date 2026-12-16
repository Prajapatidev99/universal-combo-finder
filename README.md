# UNIVERSAL COMBO FINDER

Minimalist, high-speed web application exclusively for **universal mobile display combo** compatibility lookup.

## Features

- **Single-Screen Search Interface**: Fast black-and-white UI (`React`, `TypeScript`, `Vite`, `Tailwind CSS`, `Lucide Icons`) with live autocomplete suggestions, typo tolerance (`samgung` / `realmy` / `redmi note 9p`), brand filtering, one-click model/combo copying, and WhatsApp sharing.
- **Offline Shop Mode (PWA)**: Service Worker (`sw.js`) + incremental per-search/per-combo/per-model cache (`localStorage`) let mobile repair counters view recently checked combos offline while blocking full-database extraction.
- **High-Speed PostgreSQL Backend**: `Node.js` + `Express` + `PostgreSQL` with trigram/compact B-tree indexes, in-memory TTL caching, Helmet security headers, and rate limiting.
- **Multi-Source Verified Dataset**: `862` universal combos, `4,521` mobile models, and `5,870` compatibility links stored in PostgreSQL, strictly excluding batteries, tempered glass, OCA, frames, charging boards, and back covers.
- **SEO & Google Search Console Ready**: `/robots.txt`, dynamic `/sitemap.xml`, server-side pre-rendered `/brand/:slug`, `/combo/:slug`, `/model/:slug`, `BreadcrumbList` / `FAQPage` / `CollectionPage` JSON-LD schema, and `/about`, `/terms`, `/privacy`, `/disclaimer`.

## Project Structure

- `scripts/` — Local PostgreSQL runner (`run_local_postgres.mjs`), production/dev startup launcher (`start.mjs`), and automated tests (`security_and_tests.mjs`)
- `server/` — Express API, PostgreSQL schema (`src/db/schema.sql`), and CSV import CLI
- `client/` — Static single-screen Search UI, Offline PWA engine, and legal pages

## Local Quick Start

1. **Install dependencies**:
   ```bash
   npm run install:all
   ```

2. **Configure environment (`server/.env`)**:
   Set `DATABASE_URL`, `PORT`, `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET`, and `PUBLIC_SITE_URL` (keep secrets out of git).

3. **Build & start** (`npm start` auto-starts local PostgreSQL on port `5432` if not already running):
   ```bash
   npm run build
   npm start
   ```
   - Web App: `http://localhost:4000`
   - Run automated tests: `npm test`

## Production Deployment & Google Indexing

- **Render (`render.yaml`)**: Push to GitHub and create a new **Blueprint** on Render. Set `PUBLIC_SITE_URL` (`https://your-domain.com`) and `ADMIN_PASSWORD` in environment variables.
- **Docker (`Dockerfile`)**:
  ```bash
  docker build -t universal-combo-finder .
  docker run -p 4000:4000 -e DATABASE_URL=... -e PUBLIC_SITE_URL=https://your-domain.com -e ADMIN_PASSWORD=... universal-combo-finder
  ```
- **Google Search Console**: Once live on HTTPS with `PUBLIC_SITE_URL` configured, verify ownership in Google Search Console and submit `https://your-domain.com/sitemap.xml` so Google crawls all brand, combo, and model landing pages.
