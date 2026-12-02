-- Lönekartläggning enligt diskrimineringslagen (3 kap. 8–12 §§): grupper med lika eller likvärdigt arbete, årlig analys och handlingsplan
CREATE TABLE IF NOT EXISTS pay_equity_groups (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  level       integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 10),  -- arbetsvärdering: krav på kunskap, ansvar, ansträngning och arbetsförhållanden
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS pay_equity_members (
  employee_id integer PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  group_id    integer NOT NULL REFERENCES pay_equity_groups(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS pay_equity_surveys (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  threshold   numeric(5,2) NOT NULL DEFAULT 5,
  analysis    text NOT NULL DEFAULT '',
  action_plan text NOT NULL DEFAULT '',
  done_at     timestamptz,
  UNIQUE (company_id, year)
);
