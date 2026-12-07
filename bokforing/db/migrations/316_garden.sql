-- Trädgårdsföretag: trädgårdsarbete med RUT, snöröjningsavtal i förskott som intäktsförs november–mars, extra utryckningar
CREATE TABLE IF NOT EXISTS gd_jobs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('private','business')),
  pnr         text,
  day         date NOT NULL,
  labour      bigint NOT NULL CHECK (labour > 0),
  plants      bigint NOT NULL DEFAULT 0 CHECK (plants >= 0),
  vat         bigint NOT NULL,
  rut         bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  CHECK (kind <> 'private' OR pnr IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gd_jobs_pnr ON gd_jobs (company_id, pnr) WHERE pnr IS NOT NULL;
CREATE TABLE IF NOT EXISTS gd_contracts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  season      integer NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  invoiced_on date NOT NULL,
  due_on      date NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, customer, season)
);
CREATE TABLE IF NOT EXISTS gd_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  season      integer NOT NULL,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, season, month)
);
CREATE TABLE IF NOT EXISTS gd_callouts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id integer NOT NULL REFERENCES gd_contracts(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
