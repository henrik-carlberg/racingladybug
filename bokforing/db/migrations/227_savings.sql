-- Besparingsprogram: åtgärder med ansvarig, mål och uppföljning mot utfallet på kontot
CREATE TABLE IF NOT EXISTS savings_actions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       text NOT NULL,
  account     integer CHECK (account BETWEEN 3000 AND 8999),
  baseline    bigint NOT NULL DEFAULT 0,        -- kostnad senaste tolv månaderna när åtgärden startade (öre)
  target      bigint NOT NULL DEFAULT 0 CHECK (target >= 0), -- planerad besparing per år (öre)
  responsible text NOT NULL DEFAULT '',
  start_date  date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
  note        text NOT NULL DEFAULT '',
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
