-- Rehabilitering: plan för återgång i arbete med åtgärder och uppföljning
CREATE TABLE IF NOT EXISTS rehab_plans (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  reason      text NOT NULL DEFAULT '',
  started_on  date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_on   date,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rehab_plans_company ON rehab_plans (company_id, employee_id);
CREATE TABLE IF NOT EXISTS rehab_actions (
  id       serial PRIMARY KEY,
  plan_id  integer NOT NULL REFERENCES rehab_plans(id) ON DELETE CASCADE,
  title    text NOT NULL,
  owner    text NOT NULL DEFAULT '',
  due_date date,
  done_on  date
);
CREATE INDEX IF NOT EXISTS rehab_actions_plan ON rehab_actions (plan_id);
