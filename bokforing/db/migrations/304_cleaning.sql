-- Städföretag: städavtal, utförda besök som faktureras per månad, RUT för privatkunder och städmaterial
CREATE TABLE IF NOT EXISTS cleaning_contracts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('private', 'business')),
  pnr         text CHECK (pnr IS NULL OR pnr ~ '^\d{12}$'),
  price       bigint NOT NULL CHECK (price > 0),
  start_on    date NOT NULL,
  ended_on    date,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'business' OR pnr IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS cleaning_invoices (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  integer NOT NULL REFERENCES cleaning_contracts(id) ON DELETE CASCADE,
  period       text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net          bigint NOT NULL,
  vat          bigint NOT NULL,
  rut          bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id),
  rut_paid_on  date,
  UNIQUE (contract_id, period)
);
CREATE TABLE IF NOT EXISTS cleaning_visits (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  integer NOT NULL REFERENCES cleaning_contracts(id) ON DELETE CASCADE,
  visited_on   date NOT NULL,
  price        bigint NOT NULL CHECK (price > 0),
  invoice_id   integer REFERENCES cleaning_invoices(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cleaning_visits_open ON cleaning_visits (company_id) WHERE invoice_id IS NULL;
CREATE TABLE IF NOT EXISTS cleaning_materials (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day          date NOT NULL,
  description  text NOT NULL,
  gross        bigint NOT NULL CHECK (gross > 0),
  voucher_id   integer REFERENCES vouchers(id)
);
