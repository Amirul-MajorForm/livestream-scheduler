-- Last day hosts can change their own availability for a month (Singapore time); NULL = no cutoff.
ALTER TABLE months ADD COLUMN IF NOT EXISTS availability_cutoff DATE;

-- A host asking ops to let them change their availability after the cutoff (or while locked).
CREATE TABLE IF NOT EXISTS availability_requests (
  id SERIAL PRIMARY KEY,
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  host_id INT NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | declined
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  until TIMESTAMPTZ                        -- approved: host may edit until this time
);
CREATE INDEX IF NOT EXISTS availability_requests_month ON availability_requests (month_id, host_id, at DESC);
