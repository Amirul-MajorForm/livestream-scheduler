-- Rate "Type" becomes the platform: TikTok, Shopee or Both (a stream run on both at once).
-- A one-platform rate used to cover either platform, so it becomes a TikTok rate plus an
-- identical Shopee rate, and an 'any' rate becomes TikTok + Shopee + Both: fees stay the same.
ALTER TABLE rate_cards DROP CONSTRAINT IF EXISTS rate_cards_stream_type_check;
INSERT INTO rate_cards (brand, label, account, period, stream_type, method, tier, gmv_min, gmv_max, base_per_hour,
  total_comms, tiktok_comms, shopee_comms, agency_comms, valid_from, valid_to, active, notes)
SELECT brand, label, account, period, 'shopee', method, tier, gmv_min, gmv_max, base_per_hour,
  total_comms, tiktok_comms, shopee_comms, agency_comms, valid_from, valid_to, active, notes
FROM rate_cards WHERE stream_type IN ('single', 'any');
INSERT INTO rate_cards (brand, label, account, period, stream_type, method, tier, gmv_min, gmv_max, base_per_hour,
  total_comms, tiktok_comms, shopee_comms, agency_comms, valid_from, valid_to, active, notes)
SELECT brand, label, account, period, 'dual', method, tier, gmv_min, gmv_max, base_per_hour,
  total_comms, tiktok_comms, shopee_comms, agency_comms, valid_from, valid_to, active, notes
FROM rate_cards WHERE stream_type = 'any';
UPDATE rate_cards SET stream_type = 'tiktok' WHERE stream_type IN ('single', 'any');
ALTER TABLE rate_cards ADD CONSTRAINT rate_cards_stream_type_check CHECK (stream_type IN ('tiktok', 'shopee', 'dual'));
