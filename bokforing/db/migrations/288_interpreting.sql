-- Tolkförmedling: tolkar (frilans med F-skatt eller anställda), uppdrag med arvode, tidsspillan och resor
CREATE TABLE IF NOT EXISTS interpreters (
  id                serial PRIMARY KEY,
  company_id        integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name              text NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('freelance', 'employee')),
  languages         text NOT NULL,
  hourly_cost       bigint NOT NULL CHECK (hourly_cost >= 0),
  f_tax_checked_on  date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS interpret_jobs (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  interpreter_id  integer NOT NULL REFERENCES interpreters(id) ON DELETE CASCADE,
  client          text NOT NULL,
  language        text NOT NULL,
  job_on          date NOT NULL,
  hours           numeric(6,2) NOT NULL CHECK (hours > 0),
  waiting_hours   numeric(6,2) NOT NULL DEFAULT 0 CHECK (waiting_hours >= 0),
  rate            bigint NOT NULL CHECK (rate > 0),
  travel          bigint NOT NULL DEFAULT 0 CHECK (travel >= 0),
  net             bigint,
  vat             bigint,
  cost            bigint,
  invoiced_on     date,
  voucher_id      integer REFERENCES vouchers(id)
);
