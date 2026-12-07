-- Åkeri: lastbilar, körningar med bränsletillägg och vägavgifter som faktureras per kund och månad, kostnader per bil och godsskador
CREATE TABLE IF NOT EXISTS haul_trucks (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  reg_no      text NOT NULL,
  name        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, reg_no)
);
CREATE TABLE IF NOT EXISTS haul_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, customer, period)
);
CREATE TABLE IF NOT EXISTS haul_jobs (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  truck_id      integer NOT NULL REFERENCES haul_trucks(id),
  customer      text NOT NULL,
  driven_on     date NOT NULL,
  route         text NOT NULL DEFAULT '',
  freight       bigint NOT NULL CHECK (freight > 0),
  surcharge_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (surcharge_pct >= 0 AND surcharge_pct <= 50),
  tolls         bigint NOT NULL DEFAULT 0 CHECK (tolls >= 0),
  invoice_id    integer REFERENCES haul_invoices(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS haul_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  truck_id    integer NOT NULL REFERENCES haul_trucks(id),
  day         date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('fuel', 'maintenance', 'other')),
  gross       bigint NOT NULL CHECK (gross > 0),
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS haul_damages (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  job_id       integer NOT NULL REFERENCES haul_jobs(id),
  description  text NOT NULL,
  reserve      bigint NOT NULL CHECK (reserve > 0),
  reserved_on  date NOT NULL,
  settled_on   date,
  paid         bigint,
  voucher_id   integer REFERENCES vouchers(id)
);
