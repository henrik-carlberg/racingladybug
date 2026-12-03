-- Avräkning av utländsk skatt: utländska intäkter med källskatt, spärrbelopp och outnyttjat belopp
CREATE TABLE IF NOT EXISTS foreign_tax_items (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year          integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  country       text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  kind          text NOT NULL CHECK (kind IN ('dividend', 'interest', 'royalty', 'services', 'other')),
  payer         text NOT NULL DEFAULT '',
  received_on   date NOT NULL,
  gross         bigint NOT NULL CHECK (gross > 0),          -- bruttointäkt i kronor (öre)
  withheld      bigint NOT NULL CHECK (withheld >= 0),     -- dragen källskatt
  treaty_pct    numeric(5,2),                              -- högsta skattesats enligt skatteavtal
  reclaim_status text NOT NULL DEFAULT 'none' CHECK (reclaim_status IN ('none', 'claimed', 'refunded')),
  refunded      bigint NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  voucher_id    integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS foreign_tax_items_company ON foreign_tax_items (company_id, year);
CREATE TABLE IF NOT EXISTS foreign_tax_years (
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year          integer NOT NULL,
  taxable_income bigint NOT NULL,                          -- hela överskottet (skattemässigt resultat)
  foreign_income bigint NOT NULL,                          -- utländska inkomster netto efter kostnader
  swedish_tax   bigint NOT NULL,                           -- svensk skatt före avräkning
  credited      bigint NOT NULL DEFAULT 0,                 -- avräknat detta år (inkl. tidigare års outnyttjade)
  carried       bigint NOT NULL DEFAULT 0,                 -- outnyttjat belopp från detta år som finns kvar att använda
  used          jsonb NOT NULL DEFAULT '[]',              -- tidigare års sparade belopp som använts detta år
  PRIMARY KEY (company_id, year)
);
