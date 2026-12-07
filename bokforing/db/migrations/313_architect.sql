-- Arkitektkontor: uppdrag i faser med fast arvode eller löpande räkning, timmar per fas, ÄTA och successiv vinstavräkning
CREATE TABLE IF NOT EXISTS arch_assignments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  client      text NOT NULL,
  name        text NOT NULL,
  created_on  date NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS arch_phases (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  assignment_id integer NOT NULL REFERENCES arch_assignments(id) ON DELETE CASCADE,
  phase         text NOT NULL CHECK (phase IN ('sketch','system','construction','followup')),
  fixed         boolean NOT NULL,
  fee           bigint NOT NULL DEFAULT 0 CHECK (fee >= 0),
  rate          bigint NOT NULL DEFAULT 0 CHECK (rate >= 0),
  budget_hours  numeric(10,2) NOT NULL DEFAULT 0 CHECK (budget_hours >= 0),
  recognized    bigint NOT NULL DEFAULT 0,
  invoiced      bigint NOT NULL DEFAULT 0,
  done          boolean NOT NULL DEFAULT false,
  UNIQUE (assignment_id, phase)
);
CREATE TABLE IF NOT EXISTS arch_changes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  phase_id    integer NOT NULL REFERENCES arch_phases(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0)
);
CREATE TABLE IF NOT EXISTS arch_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  phase_id    integer NOT NULL REFERENCES arch_phases(id) ON DELETE CASCADE,
  day         date NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS arch_hours (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  phase_id    integer NOT NULL REFERENCES arch_phases(id) ON DELETE CASCADE,
  day         date NOT NULL,
  person      text NOT NULL,
  hours       numeric(8,2) NOT NULL CHECK (hours > 0),
  invoice_id  integer REFERENCES arch_invoices(id)
);
CREATE TABLE IF NOT EXISTS arch_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
