-- Friskvårdsbidrag per anställd (skattefritt upp till bolagets tak, annars förmån) och rader som lagts på lönekörningar
CREATE TABLE IF NOT EXISTS wellness_settings (
  company_id   integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  yearly_limit bigint NOT NULL DEFAULT 500000,
  activities   text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS wellness_payments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  paid_on     date NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  description text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wellness_payments_emp ON wellness_payments(company_id, employee_id, paid_on);
-- Föräldralön, förmån för friskvård och personalgåvor som lagts som rad på en lönekörning (tas bort om raden tas bort från lönespecen)
CREATE TABLE IF NOT EXISTS pay_extra_payouts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  run_id      integer NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('parental', 'wellness', 'gift')),
  ref         text NOT NULL,
  amount      bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pay_extra_payouts_ref ON pay_extra_payouts(company_id, kind, ref);
CREATE INDEX IF NOT EXISTS pay_extra_payouts_run ON pay_extra_payouts(run_id, employee_id);
