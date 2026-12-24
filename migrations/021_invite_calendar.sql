-- Which Google calendar each invite's event lives on, so events stay reachable after GCAL_CALENDAR_ID
-- changes (e.g. moving from the sender's own calendar to the shared Livestream 2.0 calendar).
-- Invites sent before this were all on the sender's main calendar.
ALTER TABLE calendar_invites ADD COLUMN IF NOT EXISTS calendar_id TEXT NOT NULL DEFAULT 'primary';
