-- What the agency charges clients (the revenue sheet's "Total Base" / "Total Comms"), one row per
-- brand / version / period / platform / tier, like rate_cards. Revenue = this charge; profit = it minus the talent fee.
CREATE TABLE IF NOT EXISTS client_rates (
  id SERIAL PRIMARY KEY,
  brand TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  account TEXT NOT NULL DEFAULT 'Brand',
  period TEXT NOT NULL DEFAULT 'All',
  stream_type TEXT NOT NULL DEFAULT 'tiktok',
  method TEXT NOT NULL DEFAULT 'base_comms',
  tier TEXT NOT NULL DEFAULT '',
  gmv_min NUMERIC,
  gmv_max NUMERIC,
  base_per_hour NUMERIC NOT NULL DEFAULT 0,
  total_comms NUMERIC NOT NULL DEFAULT 0,
  tiktok_comms NUMERIC NOT NULL DEFAULT 0,
  shopee_comms NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_rates_brand_idx ON client_rates (lower(brand));

-- Who can open Revenue & profit (the sidebar tab is hidden from everyone else).
INSERT INTO settings (key, value) VALUES ('revenue_viewers', '["amirul@majorform.co", "clarice@majorform.co"]')
ON CONFLICT (key) DO NOTHING;
