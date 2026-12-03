-- Investeraravdrag (IL 43 kap): företagets villkor per emission och underlag per investerare (kontrolluppgift KU28)
CREATE TABLE IF NOT EXISTS investor_issues (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  paid_year       integer NOT NULL CHECK (paid_year BETWEEN 2013 AND 2100),
  avg_employees   numeric(8,2) NOT NULL DEFAULT 0 CHECK (avg_employees >= 0),
  turnover        bigint NOT NULL DEFAULT 0 CHECK (turnover >= 0),
  balance_total   bigint NOT NULL DEFAULT 0 CHECK (balance_total >= 0),
  payroll_base    bigint NOT NULL DEFAULT 0 CHECK (payroll_base >= 0),
  main_business   boolean NOT NULL DEFAULT true,
  difficulty      boolean NOT NULL DEFAULT false,
  listed          boolean NOT NULL DEFAULT false,
  ku_submitted_on date,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS investor_subscriptions (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  issue_id        integer NOT NULL REFERENCES investor_issues(id) ON DELETE CASCADE,
  investor        text NOT NULL,
  pnr             text NOT NULL,
  shares          integer NOT NULL CHECK (shares > 0),
  paid            bigint NOT NULL CHECK (paid > 0),
  paid_on         date NOT NULL,
  votes_pct       numeric(5,2) NOT NULL DEFAULT 0 CHECK (votes_pct BETWEEN 0 AND 100),
  disposed_on     date,
  value_transfer  bigint NOT NULL DEFAULT 0 CHECK (value_transfer >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS investor_subscriptions_issue ON investor_subscriptions(issue_id);
