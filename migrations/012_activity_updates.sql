-- Change history shown at the bottom of each admin page.
CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  author TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_log_page ON activity_log (page, at DESC);

-- Availability changes made by hosts, with any pre-planned or published streams they clash with.
CREATE TABLE IF NOT EXISTS availability_changes (
  id SERIAL PRIMARY KEY,
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  host_id INT NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_email TEXT NOT NULL DEFAULT '',
  added JSONB NOT NULL DEFAULT '[]',
  removed JSONB NOT NULL DEFAULT '[]',
  conflicts JSONB NOT NULL DEFAULT '[]',
  seen_at TIMESTAMPTZ,
  seen_by TEXT
);
CREATE INDEX IF NOT EXISTS availability_changes_unseen ON availability_changes (month_id) WHERE seen_at IS NULL;
