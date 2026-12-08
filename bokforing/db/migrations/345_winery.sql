-- Vingård och cider: skörd, tillverkning till buteljering, försäljning och alkoholskatt per månad
CREATE TABLE IF NOT EXISTS wn_harvests (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  variety     text NOT NULL,
  kg          numeric(10,1) NOT NULL CHECK (kg > 0),
  day         date NOT NULL
);
CREATE TABLE IF NOT EXISTS wn_batches (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  variety     text NOT NULL DEFAULT '',
  started_on  date NOT NULL,
  abv         integer NOT NULL CHECK (abv >= 0 AND abv <= 220),
  cost        bigint NOT NULL DEFAULT 0,
  liters      numeric(12,1),
  bottled_on  date,
  sold        numeric(12,1) NOT NULL DEFAULT 0,
  cogs        bigint NOT NULL DEFAULT 0,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS wn_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES wn_batches(id) ON DELETE CASCADE,
  channel     text NOT NULL CHECK (channel IN ('farm','trade','systembolaget')),
  buyer       text NOT NULL,
  liters      numeric(12,1) NOT NULL CHECK (liters > 0),
  abv         integer NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  cogs        bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS wn_sales_company ON wn_sales (company_id, day);
CREATE TABLE IF NOT EXISTS wn_taxes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month       text NOT NULL,
  liters      numeric(12,1) NOT NULL,
  tax         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, month)
);
