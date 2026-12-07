-- Flyttfirma: flyttuppdrag med RUT på arbetet, magasinering per månad och avsättning för flyttskador
CREATE TABLE IF NOT EXISTS mv_jobs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('private','business')),
  pnr         text,
  pricing     text NOT NULL CHECK (pricing IN ('fixed','hourly')),
  hours       numeric(8,2) NOT NULL DEFAULT 0,
  rate        bigint NOT NULL DEFAULT 0,
  labour      bigint NOT NULL CHECK (labour > 0),
  material    bigint NOT NULL DEFAULT 0 CHECK (material >= 0),
  travel      bigint NOT NULL DEFAULT 0 CHECK (travel >= 0),
  move_date   date NOT NULL,
  invoiced_on date,
  net         bigint,
  vat         bigint,
  rut         bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  CHECK (kind <> 'private' OR pnr IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS mv_jobs_pnr ON mv_jobs (company_id, pnr) WHERE pnr IS NOT NULL;
CREATE TABLE IF NOT EXISTS mv_storage (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  unit        text NOT NULL DEFAULT '',
  monthly     bigint NOT NULL CHECK (monthly > 0),
  start_on    date NOT NULL,
  end_on      date
);
CREATE TABLE IF NOT EXISTS mv_storage_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  storage_id  integer NOT NULL REFERENCES mv_storage(id) ON DELETE CASCADE,
  period      text NOT NULL,
  gross       bigint NOT NULL,
  vat         bigint NOT NULL,
  invoiced_on date NOT NULL,
  due_on      date NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (storage_id, period)
);
CREATE TABLE IF NOT EXISTS mv_damages (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  job_id      integer REFERENCES mv_jobs(id) ON DELETE SET NULL,
  description text NOT NULL,
  day         date NOT NULL,
  reserve     bigint NOT NULL CHECK (reserve > 0),
  settled_on  date,
  paid        bigint,
  insurance   bigint,
  voucher_id  integer REFERENCES vouchers(id)
);
