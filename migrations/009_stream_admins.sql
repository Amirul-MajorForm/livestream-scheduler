-- Who on the team looks after each stream (the sheet's "Admin" column). Keyed like comments, so it
-- stays with the stream across versions of the schedule.
CREATE TABLE IF NOT EXISTS stream_admins (
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  stream_key TEXT NOT NULL,
  admin TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month_id, stream_key)
);
