-- Phones and computers used to run streams, and which ones each stream uses. Keyed like admins, so a
-- stream keeps its devices across versions of the schedule.
CREATE TABLE IF NOT EXISTS devices (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('phone', 'computer')),
  sort_order INT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS devices_kind_name ON devices (kind, lower(name));

CREATE TABLE IF NOT EXISTS stream_devices (
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  stream_key TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  computer TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month_id, stream_key)
);
