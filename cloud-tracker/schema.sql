CREATE TABLE IF NOT EXISTS readings (
  timestamp_ms INTEGER PRIMARY KEY,
  value_mg_dl INTEGER NOT NULL,
  trend_arrow INTEGER,
  factory_ts TEXT,
  local_ts TEXT,
  patient_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_readings_ts ON readings(timestamp_ms DESC);

CREATE TABLE IF NOT EXISTS auth_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  account_id TEXT NOT NULL,
  region TEXT NOT NULL,
  patient_id TEXT,
  patient_name TEXT,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  urgent_low INTEGER NOT NULL DEFAULT 55,
  target_low INTEGER NOT NULL DEFAULT 70,
  target_high INTEGER NOT NULL DEFAULT 180,
  urgent_high INTEGER NOT NULL DEFAULT 250,
  patient_name TEXT
);

INSERT OR IGNORE INTO settings (id, urgent_low, target_low, target_high, urgent_high)
VALUES (1, 55, 70, 180, 250);

CREATE TABLE IF NOT EXISTS user_prefs (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lang TEXT NOT NULL DEFAULT 'en',
  unit TEXT NOT NULL DEFAULT 'mg/dL',
  timezone TEXT NOT NULL DEFAULT 'UTC'
);

INSERT OR IGNORE INTO user_prefs (id, lang, unit, timezone)
VALUES (1, 'en', 'mg/dL', 'UTC');

CREATE TABLE IF NOT EXISTS sync_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_ok_ms INTEGER,
  last_err_ms INTEGER,
  last_error TEXT
);
