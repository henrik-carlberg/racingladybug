-- Förbättringsutgifter på annans fastighet (hyresgästanpassning) kopplade till anläggningsregistret
CREATE TABLE IF NOT EXISTS leasehold_improvements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  asset_id    integer NOT NULL UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
  premises    text NOT NULL,
  landlord    text NOT NULL DEFAULT '',
  lease_end   date NOT NULL,
  planned_months integer NOT NULL CHECK (planned_months BETWEEN 1 AND 1200),
  created_at  timestamptz NOT NULL DEFAULT now()
);
