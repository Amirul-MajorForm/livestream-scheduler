-- No agency share is taken off talent fees any more (it used to be 20% on most rates).
-- 1. Fees recorded from the sheets were after that share: add it back, using the agency % of the
--    rate version the sheet used for that stream (20% when unknown, as in the 2025 sheet).
UPDATE stream_sales s
   SET recorded_fee = ROUND(s.recorded_fee / (1 - COALESCE((
         SELECT max(r.agency_comms) FROM rate_cards r
          WHERE lower(r.brand) = lower(s.brand) AND r.label = s.rate_label AND s.rate_label <> '' AND r.agency_comms < 1
       ), 0.2)), 2)
 WHERE s.recorded_fee IS NOT NULL AND s.recorded_fee <> 0;
-- 2. Rates: no agency share.
UPDATE rate_cards SET agency_comms = 0;
ALTER TABLE rate_cards ALTER COLUMN agency_comms SET DEFAULT 0;
