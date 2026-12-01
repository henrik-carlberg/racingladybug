-- Budgetuppföljning: tröskel för avvikelser och förklaringar per konto och månad
CREATE TABLE IF NOT EXISTS budget_followup_settings (
  company_id    integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  threshold_pct numeric(6,2) NOT NULL DEFAULT 10 CHECK (threshold_pct >= 0 AND threshold_pct <= 1000),
  threshold_amount bigint NOT NULL DEFAULT 1000000 CHECK (threshold_amount >= 0)
);
CREATE TABLE IF NOT EXISTS budget_variance_notes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  month       integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  account     integer NOT NULL CHECK (account BETWEEN 3000 AND 8999),
  explanation text NOT NULL,
  action      text NOT NULL DEFAULT '',
  responsible_id integer REFERENCES users(id) ON DELETE SET NULL,
  updated_by  integer REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, year, month, account)
);
