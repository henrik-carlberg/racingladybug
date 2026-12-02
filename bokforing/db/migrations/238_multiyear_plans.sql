-- Flerårsplan: scenarier med antaganden per år utifrån senaste årets utfall
CREATE TABLE IF NOT EXISTS multiyear_plans (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  assumptions jsonb NOT NULL,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
