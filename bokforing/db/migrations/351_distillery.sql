-- Destilleri: tillverkning till fatlagring med mätningar, buteljering, försäljning och export och alkoholskatt per liter ren alkohol
CREATE TABLE IF NOT EXISTS dy_batches (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  kind        text NOT NULL DEFAULT '',
  started_on  date NOT NULL,
  cost        bigint NOT NULL DEFAULT 0,
  cask_liters numeric(12,1),
  cask_abv    integer,
  first_lpa   numeric(12,2),
  bottled_on  date,
  liters      numeric(12,1),
  abv         integer CHECK (abv > 0 AND abv <= 960),
  sold        numeric(12,1) NOT NULL DEFAULT 0,
  cogs        bigint NOT NULL DEFAULT 0,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS dy_gaugings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES dy_batches(id) ON DELETE CASCADE,
  day         date NOT NULL,
  liters      numeric(12,1) NOT NULL,
  abv         integer NOT NULL,
  lpa         numeric(12,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS dy_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES dy_batches(id) ON DELETE CASCADE,
  channel     text NOT NULL CHECK (channel IN ('systembolaget','trade','export')),
  buyer       text NOT NULL,
  liters      numeric(12,1) NOT NULL CHECK (liters > 0),
  lpa         numeric(12,2) NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  cogs        bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS dy_sales_company ON dy_sales (company_id, day);
CREATE TABLE IF NOT EXISTS dy_taxes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month       text NOT NULL,
  lpa         numeric(12,2) NOT NULL,
  tax         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, month)
);
