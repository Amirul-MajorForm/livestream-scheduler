-- Who cancelled a stream, for the cancellation tracker: 'host', 'brand', 'majorform', 'other', or '' (not recorded).
ALTER TABLE scheduled_streams ADD COLUMN IF NOT EXISTS cancelled_by TEXT NOT NULL DEFAULT '';
