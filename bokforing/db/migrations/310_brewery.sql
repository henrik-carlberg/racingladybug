-- Bryggeri: batcher med pågående tillverkning, tappning till färdiga varor, försäljning med pant och alkoholskatt per månad
CREATE TABLE IF NOT EXISTS brew_batches (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  style           text NOT NULL DEFAULT '',
  abv             integer NOT NULL CHECK (abv BETWEEN 0 AND 700),
  planned_liters  numeric(12,1) NOT NULL CHECK (planned_liters > 0),
  cost            bigint NOT NULL DEFAULT 0,
  produced_liters numeric(12,1),
  packaged_on     date,
  best_before     date,
  sold_liters     numeric(12,1) NOT NULL DEFAULT 0,
  cogs            bigint NOT NULL DEFAULT 0,
  created_on      date NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS brew_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES brew_batches(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS brew_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES brew_batches(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  day         date NOT NULL,
  liters      numeric(12,1) NOT NULL CHECK (liters > 0),
  units       integer NOT NULL DEFAULT 0 CHECK (units >= 0),
  beer_net    bigint NOT NULL CHECK (beer_net > 0),
  pant_net    bigint NOT NULL DEFAULT 0 CHECK (pant_net >= 0),
  vat         bigint NOT NULL,
  cogs        bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS brew_sales_period ON brew_sales (company_id, day);
CREATE TABLE IF NOT EXISTS brew_tax_returns (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  rate        bigint NOT NULL CHECK (rate > 0),
  basis       numeric(14,1) NOT NULL,
  tax         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, period)
);
CREATE TABLE IF NOT EXISTS brew_pant_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
