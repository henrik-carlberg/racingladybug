-- Konst i verksamheten: register med avdragsbedömning
CREATE TABLE IF NOT EXISTS artworks (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title        text NOT NULL,
  artist       text NOT NULL DEFAULT '',
  original     boolean NOT NULL DEFAULT true,
  acquired_on  date NOT NULL,
  cost         bigint NOT NULL CHECK (cost > 0),          -- anskaffningsvärde exkl. moms
  location     text NOT NULL DEFAULT '',
  treatment    text NOT NULL CHECK (treatment IN ('expense', 'depreciate', 'asset')),
  voucher_id   integer REFERENCES vouchers(id) ON DELETE SET NULL,
  disposed_on  date,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS artworks_company ON artworks (company_id, acquired_on);
