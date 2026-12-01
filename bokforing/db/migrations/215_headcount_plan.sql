-- Personalplanering: planerade anställningar, avgångar och lönerevisioner
CREATE TABLE IF NOT EXISTS headcount_settings (
  company_id   integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  pension_pct  numeric(5,2) NOT NULL DEFAULT 4.5 CHECK (pension_pct >= 0 AND pension_pct <= 50),
  vacation_pct numeric(5,2) NOT NULL DEFAULT 12 CHECK (vacation_pct >= 0 AND vacation_pct <= 30),
  fee_pct      numeric(5,2) NOT NULL DEFAULT 31.42 CHECK (fee_pct >= 0 AND fee_pct <= 50)
);
CREATE TABLE IF NOT EXISTS headcount_plan (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('hire', 'leave', 'raise')),
  employee_id integer REFERENCES employees(id) ON DELETE CASCADE,
  title       text NOT NULL DEFAULT '',
  amount      bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),  -- månadslön vid nyanställning, höjning per månad vid lönerevision (öre)
  start_month date NOT NULL,                                   -- första dagen i månaden
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS headcount_plan_company ON headcount_plan (company_id);
