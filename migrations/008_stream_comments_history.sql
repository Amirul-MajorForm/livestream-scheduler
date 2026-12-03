-- Comments and change history for schedule rows. Both follow the stream rather than one version's
-- row: they're keyed by month + date + start time + brand + platform ("stream key"), so they carry
-- across versions and re-runs, and are re-keyed when a stream's date, time, brand or platform is edited.
CREATE TABLE IF NOT EXISTS stream_comments (
  id SERIAL PRIMARY KEY,
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  stream_key TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stream_comments_key_idx ON stream_comments (month_id, stream_key);

CREATE TABLE IF NOT EXISTS stream_history (
  id SERIAL PRIMARY KEY,
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  stream_key TEXT NOT NULL,
  run_id INT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stream_history_key_idx ON stream_history (month_id, stream_key);

-- Who may change a stream's status (Tentative / Confirmed). Editable in the app by the people listed.
INSERT INTO settings (key, value) VALUES ('status_editors', '["amirul@majorform.co", "clarice@majorform.co"]')
ON CONFLICT (key) DO NOTHING;
