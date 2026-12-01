-- Attestordning: beloppsgräns per person och typ, och ersättare under frånvaro
CREATE TABLE IF NOT EXISTS attest_limits (
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('supplier_invoice', 'payment', 'expense')),
  max_amount bigint CHECK (max_amount IS NULL OR max_amount >= 0),   -- NULL = obegränsat
  PRIMARY KEY (company_id, user_id, kind)
);
CREATE TABLE IF NOT EXISTS attest_delegations (
  id         serial PRIMARY KEY,
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  from_user  integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_date  date NOT NULL,
  to_date    date NOT NULL,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date AND from_user <> to_user)
);
CREATE INDEX IF NOT EXISTS attest_delegations_company ON attest_delegations (company_id, to_user);
