-- Isolated PostgreSQL schema for Yinuo Study
-- Recommended ECS setup (run once as postgres superuser):
--   CREATE USER yinuo_study_app WITH PASSWORD 'STRONG_PASSWORD';
--   CREATE DATABASE yinuo_study OWNER yinuo_study_app;
--   REVOKE ALL ON DATABASE yinuo_study FROM PUBLIC;

CREATE TABLE IF NOT EXISTS family_spaces (
  family_code TEXT PRIMARY KEY,
  passcode_hash TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS word_books (
  family_code TEXT NOT NULL REFERENCES family_spaces(family_code) ON DELETE CASCADE,
  id TEXT NOT NULL,
  parent_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  cover_emoji TEXT NOT NULL DEFAULT '📚',
  color TEXT,
  kind TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (family_code, id)
);

ALTER TABLE word_books ADD COLUMN IF NOT EXISTS parent_id TEXT;
ALTER TABLE word_books ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE word_books ADD COLUMN IF NOT EXISTS kind TEXT;

CREATE INDEX IF NOT EXISTS idx_word_books_updated ON word_books (family_code, updated_at);

CREATE TABLE IF NOT EXISTS words (
  family_code TEXT NOT NULL REFERENCES family_spaces(family_code) ON DELETE CASCADE,
  id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  text TEXT NOT NULL,
  phonetic_us TEXT NOT NULL DEFAULT '',
  phonetic_uk TEXT NOT NULL DEFAULT '',
  meaning TEXT NOT NULL DEFAULT '',
  pos TEXT,
  example_en TEXT,
  example_zh TEXT,
  emoji TEXT,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (family_code, id)
);

ALTER TABLE words ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_words_updated ON words (family_code, updated_at);

CREATE TABLE IF NOT EXISTS memory_states (
  family_code TEXT NOT NULL REFERENCES family_spaces(family_code) ON DELETE CASCADE,
  word_id TEXT NOT NULL,
  stability DOUBLE PRECISION NOT NULL DEFAULT 0,
  difficulty DOUBLE PRECISION NOT NULL DEFAULT 0,
  elapsed_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  scheduled_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'New',
  due_at TIMESTAMPTZ NOT NULL,
  last_review_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (family_code, word_id)
);

CREATE INDEX IF NOT EXISTS idx_memory_states_updated ON memory_states (family_code, updated_at);

CREATE TABLE IF NOT EXISTS mistake_entries (
  family_code TEXT NOT NULL REFERENCES family_spaces(family_code) ON DELETE CASCADE,
  word_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  wrong_count INTEGER NOT NULL DEFAULT 0,
  consecutive_correct INTEGER NOT NULL DEFAULT 0,
  last_error_type TEXT NOT NULL DEFAULT 'meaning',
  is_manual_star BOOLEAN NOT NULL DEFAULT FALSE,
  last_wrong_at TIMESTAMPTZ NOT NULL,
  last_correct_date TEXT,
  resolved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (family_code, word_id)
);

CREATE INDEX IF NOT EXISTS idx_mistake_entries_updated ON mistake_entries (family_code, updated_at);

CREATE TABLE IF NOT EXISTS review_logs (
  family_code TEXT NOT NULL REFERENCES family_spaces(family_code) ON DELETE CASCADE,
  id TEXT NOT NULL,
  word_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  rating INTEGER NOT NULL,
  is_correct BOOLEAN NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  reviewed_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (family_code, id)
);

CREATE INDEX IF NOT EXISTS idx_review_logs_reviewed ON review_logs (family_code, reviewed_at);
