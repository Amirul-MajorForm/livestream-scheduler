-- What people did with "Suggestions from past sales" on a schedule version: applied moves (with where
-- the stream was, so they can be undone) and dismissed suggestions (hidden from then on).
CREATE TABLE IF NOT EXISTS suggestion_actions (
  id SERIAL PRIMARY KEY,
  run_id INT NOT NULL REFERENCES schedule_runs(id) ON DELETE CASCADE,
  stream_id INT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('applied', 'dismissed', 'undone')),
  from_date DATE NOT NULL, from_start INT NOT NULL, from_end INT NOT NULL, from_room TEXT NOT NULL DEFAULT '',
  to_date DATE NOT NULL, to_start INT NOT NULL, to_end INT NOT NULL, to_room TEXT NOT NULL DEFAULT '',
  gain NUMERIC NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suggestion_actions_run ON suggestion_actions (run_id);
