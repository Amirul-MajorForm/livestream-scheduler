-- Partner Google Sheets that get a brand's published schedule pushed into one of their tabs
-- (e.g. ClickAsia's Sebamed briefing sheet, tab "Sebamed Schedule").
CREATE TABLE IF NOT EXISTS partner_sheets (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  spreadsheet_id TEXT NOT NULL,
  tab TEXT NOT NULL,
  brand TEXT NOT NULL,
  last_pushed_at TIMESTAMPTZ,
  last_pushed_by TEXT NOT NULL DEFAULT '',
  last_result TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
