-- Google Calendar invites sent to hosts (from the sending account's calendar), one per stream.
CREATE TABLE IF NOT EXISTS calendar_invites (
  month_id INT NOT NULL REFERENCES months(id) ON DELETE CASCADE,
  stream_key TEXT NOT NULL,
  date DATE NOT NULL,
  event_id TEXT NOT NULL,
  attendees TEXT[] NOT NULL DEFAULT '{}',
  sig TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (month_id, stream_key)
);
