-- Filmproduktion: produktioner med budget, kostnader som pågående arbete, produktionsstöd, förköp, leverans och licensförsäljning
CREATE TABLE IF NOT EXISTS fp_productions (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name         text NOT NULL,
  budget       bigint NOT NULL DEFAULT 0 CHECK (budget >= 0),
  planned_on   date,
  cost         bigint NOT NULL DEFAULT 0,
  support      bigint NOT NULL DEFAULT 0,
  presale      bigint NOT NULL DEFAULT 0,
  delivered_on date,
  expense      bigint,
  surplus      bigint,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS fp_financing (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  production_id integer NOT NULL REFERENCES fp_productions(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('cost','support','presale')),
  party         text NOT NULL,
  amount        bigint NOT NULL CHECK (amount > 0),
  day           date NOT NULL,
  voucher_id    integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fp_sales (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  production_id integer NOT NULL REFERENCES fp_productions(id) ON DELETE CASCADE,
  market        text NOT NULL CHECK (market IN ('se','eu','world')),
  buyer         text NOT NULL,
  vat_no        text,
  net           bigint NOT NULL CHECK (net > 0),
  day           date NOT NULL,
  voucher_id    integer REFERENCES vouchers(id)
);
