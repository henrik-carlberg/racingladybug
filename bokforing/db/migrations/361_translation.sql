-- Översättningsbyrå: uppdrag per ord eller timme, frilansande översättare och fakturering efter köparens land
CREATE TABLE IF NOT EXISTS ot_jobs (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  market       text NOT NULL CHECK (market IN ('se','eu','world')),
  vat_no       text,
  pair         text NOT NULL,
  unit         text NOT NULL CHECK (unit IN ('word','hour')),
  qty          integer NOT NULL CHECK (qty > 0),
  unit_price   bigint NOT NULL CHECK (unit_price > 0),
  net          bigint NOT NULL CHECK (net > 0),
  cost         bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),
  due_on       date NOT NULL,
  invoiced_on  date
);
CREATE INDEX IF NOT EXISTS ot_jobs_company ON ot_jobs (company_id, invoiced_on);
CREATE TABLE IF NOT EXISTS ot_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  job_id      integer NOT NULL REFERENCES ot_jobs(id) ON DELETE CASCADE,
  translator  text NOT NULL,
  net         bigint NOT NULL CHECK (net >= 0),
  day         date NOT NULL
);
