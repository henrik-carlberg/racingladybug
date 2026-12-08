-- Sotning: taxa med 25 % moms, brandskyddskontroll med frist per objekt, reparationer med ROT inom det gemensamma taket
CREATE TABLE IF NOT EXISTS ch_properties (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  owner           text NOT NULL,
  address         text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('private','company')),
  pnr             text,
  interval_years  integer NOT NULL CHECK (interval_years IN (2,4,8)),
  last_inspection date,
  UNIQUE (company_id, address)
);
CREATE TABLE IF NOT EXISTS ch_jobs (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  property_id  integer NOT NULL REFERENCES ch_properties(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('sweep','inspection','repair')),
  day          date NOT NULL,
  net          bigint NOT NULL,
  vat          bigint NOT NULL,
  rot          bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id)
);
