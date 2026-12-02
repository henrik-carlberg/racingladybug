-- Skyddsronder: planerade ronder per område med checklista; brister blir åtgärder i handlingsplanen (work_risks)
CREATE TABLE IF NOT EXISTS safety_rounds (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  area             text NOT NULL,
  frequency_months integer NOT NULL DEFAULT 12 CHECK (frequency_months BETWEEN 1 AND 60),
  next_due         date NOT NULL,
  created_by       integer REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (company_id, area)
);
CREATE TABLE IF NOT EXISTS safety_round_runs (
  id        serial PRIMARY KEY,
  round_id  integer NOT NULL REFERENCES safety_rounds(id) ON DELETE CASCADE,
  done_on   date NOT NULL,
  results   jsonb NOT NULL,
  findings  integer NOT NULL DEFAULT 0,
  notes     text NOT NULL DEFAULT '',
  done_by   integer REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS safety_round_runs_round ON safety_round_runs (round_id, done_on DESC);
