-- Personaluthyrning: uppdrag hos kund med timpris och lönekostnad, rapporterade timmar per månad och fakturering
CREATE TABLE IF NOT EXISTS staff_assignments (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id  integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  customer_id  integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  hourly_rate  bigint NOT NULL CHECK (hourly_rate > 0),
  hourly_cost  bigint NOT NULL CHECK (hourly_cost >= 0),
  construction boolean NOT NULL DEFAULT false,
  start_on     date NOT NULL,
  end_on       date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (end_on IS NULL OR end_on >= start_on)
);
CREATE TABLE IF NOT EXISTS staff_hours (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  assignment_id integer NOT NULL REFERENCES staff_assignments(id) ON DELETE CASCADE,
  period        text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  hours         numeric(7,2) NOT NULL CHECK (hours > 0 AND hours <= 744),
  net           bigint,
  vat           bigint,
  invoiced_on   date,
  voucher_id    integer REFERENCES vouchers(id),
  UNIQUE (assignment_id, period)
);
CREATE INDEX IF NOT EXISTS staff_assignments_company ON staff_assignments(company_id);
