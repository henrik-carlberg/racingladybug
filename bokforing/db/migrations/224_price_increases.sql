-- Generell prishöjning till kunder: artiklar, kundprisavtal och avtal från ett datum, med avisering
CREATE TABLE IF NOT EXISTS price_increases (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  pct            numeric(6,2) NOT NULL CHECK (pct > -50 AND pct <= 100 AND pct <> 0),
  round_kr       boolean NOT NULL DEFAULT true,
  effective_date date NOT NULL,
  products       boolean NOT NULL DEFAULT true,
  agreements     boolean NOT NULL DEFAULT true,
  contracts      boolean NOT NULL DEFAULT true,
  message        text NOT NULL DEFAULT '',
  status         text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'applied', 'cancelled')),
  applied_at     timestamptz,
  changed        integer NOT NULL DEFAULT 0,
  notified       integer NOT NULL DEFAULT 0,
  created_by     integer REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
