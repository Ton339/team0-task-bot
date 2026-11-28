-- ClickUp user <-> Discord user links (many-to-many)
CREATE TABLE IF NOT EXISTS links (
  clickup_user_id   TEXT NOT NULL,
  clickup_username  TEXT NOT NULL,
  discord_user_id   TEXT NOT NULL,
  role_id           TEXT NOT NULL,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (clickup_user_id, discord_user_id)
);

-- One row per daily run (Bangkok date). Acts as a lock so a day never runs twice.
CREATE TABLE IF NOT EXISTS runs (
  run_date     TEXT PRIMARY KEY,          -- YYYY-MM-DD (Asia/Bangkok)
  status       TEXT NOT NULL,             -- running | done | failed
  started_at   TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at  TEXT,
  detail       TEXT
);

-- Key/value settings (channel ids the bot created or found)
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

-- Every message sent on a day, so a role is never tagged twice in one day
CREATE TABLE IF NOT EXISTS daily_sends (
  run_date  TEXT NOT NULL,
  target    TEXT NOT NULL,                -- 'dashboard' or 'user:<clickup_user_id>'
  sent_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (run_date, target)
);

