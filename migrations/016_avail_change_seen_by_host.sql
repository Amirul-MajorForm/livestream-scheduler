-- Availability changes made by ops are shown to the host until they press "Got it".
ALTER TABLE availability_changes ADD COLUMN IF NOT EXISTS by_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE availability_changes ADD COLUMN IF NOT EXISTS host_seen_at TIMESTAMPTZ;
-- Hosts already know about their own earlier changes.
UPDATE availability_changes SET host_seen_at = at WHERE host_seen_at IS NULL AND NOT by_admin;
