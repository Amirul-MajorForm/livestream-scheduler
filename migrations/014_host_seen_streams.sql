-- What each host's schedule looked like when they last pressed "Got it", so new and changed
-- streams can be highlighted on their schedule.
CREATE TABLE IF NOT EXISTS host_seen_streams (
  host_id INT NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  snapshot JSONB NOT NULL DEFAULT '{}',
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (host_id, month_id)
);
