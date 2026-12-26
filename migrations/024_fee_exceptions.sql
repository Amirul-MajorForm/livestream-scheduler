-- A talent fee keyed in by hand for one stream (an agreed one-off, a short stream, a discount).
-- It beats Payment rates and stays when the GMV changes; clear it to go back to the rates.
ALTER TABLE stream_sales ADD COLUMN IF NOT EXISTS fee_exception NUMERIC;
ALTER TABLE stream_sales ADD COLUMN IF NOT EXISTS fee_exception_note TEXT NOT NULL DEFAULT '';
