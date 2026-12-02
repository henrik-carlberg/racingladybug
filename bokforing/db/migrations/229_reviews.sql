-- Medarbetarsamtal: planerade och hållna samtal per anställd, anteckningar och mål med uppföljning
CREATE TABLE IF NOT EXISTS employee_reviews (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  planned_on  date NOT NULL,
  held_on     date,
  notes       text NOT NULL DEFAULT '',
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_reviews_company ON employee_reviews (company_id, employee_id);
CREATE TABLE IF NOT EXISTS review_goals (
  id           serial PRIMARY KEY,
  review_id    integer NOT NULL REFERENCES employee_reviews(id) ON DELETE CASCADE,
  title        text NOT NULL,
  due_date     date,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'met', 'not_met')),
  followed_up_on date,
  note         text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS review_goals_review ON review_goals (review_id);
