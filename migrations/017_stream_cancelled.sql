-- A stream can be cancelled: it stays in the schedule (with the reason) but counts for nothing,
-- and its calendar invite is cancelled.
ALTER TABLE scheduled_streams DROP CONSTRAINT IF EXISTS scheduled_streams_status_chk;
ALTER TABLE scheduled_streams ADD CONSTRAINT scheduled_streams_status_chk CHECK (status IN ('tentative', 'confirmed', 'cancelled'));
ALTER TABLE scheduled_streams ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE scheduled_streams ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
