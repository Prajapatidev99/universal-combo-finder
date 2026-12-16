-- Universal Display Combo Compatibility Database Schema (PostgreSQL)
-- Strictly scoped to Universal Mobile Display Combos only.

-- Enable trigram indexing when permitted for ultra-fast partial ILIKE search
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm extension not enabled (continuing with standard indexes): %', SQLERRM;
END $$;

CREATE TABLE IF NOT EXISTS brands (
  id SERIAL PRIMARY KEY,
  brand_name TEXT NOT NULL CHECK (LENGTH(TRIM(brand_name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_brands_name_lower
  ON brands (LOWER(TRIM(brand_name)));

CREATE TABLE IF NOT EXISTS universal_combos (
  id SERIAL PRIMARY KEY,
  combo_name TEXT NOT NULL CHECK (LENGTH(TRIM(combo_name)) > 0),
  combo_code TEXT NOT NULL CHECK (LENGTH(TRIM(combo_code)) > 0),
  description TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('verified', 'unverified', 'pending_correction')),
  source TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_universal_combos_code_lower
  ON universal_combos (LOWER(TRIM(combo_code)));

CREATE INDEX IF NOT EXISTS idx_universal_combos_name_lower
  ON universal_combos (LOWER(combo_name) text_pattern_ops);

CREATE INDEX IF NOT EXISTS idx_universal_combos_code_compact
  ON universal_combos (LOWER(REGEXP_REPLACE(combo_code, '[^a-zA-Z0-9]+', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_universal_combos_name_compact
  ON universal_combos (LOWER(REGEXP_REPLACE(combo_name, '[^a-zA-Z0-9]+', '', 'g')));

CREATE INDEX IF NOT EXISTS idx_universal_combos_verification
  ON universal_combos (verification_status);

CREATE TABLE IF NOT EXISTS mobile_models (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
  model_name TEXT NOT NULL CHECK (LENGTH(TRIM(model_name)) > 0),
  model_number TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_models_brand_model_lower
  ON mobile_models (brand_id, LOWER(TRIM(model_name)));

CREATE INDEX IF NOT EXISTS idx_mobile_models_brand_id
  ON mobile_models (brand_id);

CREATE INDEX IF NOT EXISTS idx_mobile_models_name_lower
  ON mobile_models (LOWER(model_name) text_pattern_ops);

CREATE INDEX IF NOT EXISTS idx_mobile_models_compact
  ON mobile_models (LOWER(REGEXP_REPLACE(model_name || ' ' || model_number || ' ' || aliases, '[^a-zA-Z0-9]+', '', 'g')));

CREATE TABLE IF NOT EXISTS combo_compatibility (
  id SERIAL PRIMARY KEY,
  combo_id INTEGER NOT NULL REFERENCES universal_combos(id) ON DELETE CASCADE,
  mobile_model_id INTEGER NOT NULL REFERENCES mobile_models(id) ON DELETE CASCADE,
  verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('verified', 'unverified', 'pending_correction')),
  source TEXT NOT NULL DEFAULT '',
  CONSTRAINT uq_combo_compatibility_pair UNIQUE (combo_id, mobile_model_id)
);

CREATE INDEX IF NOT EXISTS idx_combo_compatibility_combo_id
  ON combo_compatibility (combo_id);

CREATE INDEX IF NOT EXISTS idx_combo_compatibility_model_id
  ON combo_compatibility (mobile_model_id);

CREATE INDEX IF NOT EXISTS idx_combo_compatibility_status
  ON combo_compatibility (verification_status);

CREATE TABLE IF NOT EXISTS data_sources (
  id SERIAL PRIMARY KEY,
  source_id TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  access_status TEXT NOT NULL,
  permission_notes TEXT NOT NULL DEFAULT '',
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  records_extracted INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pending_corrections (
  id SERIAL PRIMARY KEY,
  combo_id INTEGER REFERENCES universal_combos(id) ON DELETE SET NULL,
  mobile_model_id INTEGER REFERENCES mobile_models(id) ON DELETE SET NULL,
  correction_type TEXT NOT NULL CHECK (
    correction_type IN ('add_model', 'remove_model', 'verify_record', 'edit_combo', 'report_duplicate', 'other')
  ),
  proposed_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

-- Lightweight privacy-safe daily traffic & search analytics (no personal IPs stored)
CREATE TABLE IF NOT EXISTS analytics_daily (
  day DATE PRIMARY KEY DEFAULT CURRENT_DATE,
  page_views INTEGER NOT NULL DEFAULT 0,
  search_requests INTEGER NOT NULL DEFAULT 0,
  zero_result_searches INTEGER NOT NULL DEFAULT 0,
  combo_views INTEGER NOT NULL DEFAULT 0,
  model_views INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS search_query_stats (
  normalized_query TEXT PRIMARY KEY,
  display_query TEXT NOT NULL,
  search_count INTEGER NOT NULL DEFAULT 1,
  zero_result_count INTEGER NOT NULL DEFAULT 0,
  last_result_count INTEGER NOT NULL DEFAULT 0,
  last_searched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_query_stats_count
  ON search_query_stats (search_count DESC, last_searched_at DESC);

CREATE INDEX IF NOT EXISTS idx_search_query_stats_zero
  ON search_query_stats (zero_result_count DESC, last_searched_at DESC);

-- Create GIN trigram indexes if pg_trgm was successfully installed
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_trgm_combo_name ON universal_combos USING GIN (LOWER(combo_name) gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_trgm_combo_code ON universal_combos USING GIN (LOWER(combo_code) gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_trgm_model_name ON mobile_models USING GIN (LOWER(model_name) gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_trgm_model_number ON mobile_models USING GIN (LOWER(model_number) gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_trgm_model_aliases ON mobile_models USING GIN (LOWER(aliases) gin_trgm_ops)';
  END IF;
END $$;
