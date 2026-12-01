-- Lånevillkor (kovenanter) per lån eller för bolaget, följs upp mot bokföringen
CREATE TABLE IF NOT EXISTS loan_covenants (
  id         serial PRIMARY KEY,
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  loan_id    integer REFERENCES loans(id) ON DELETE CASCADE,
  lender     text NOT NULL DEFAULT '',
  metric     text NOT NULL CHECK (metric IN ('equity_ratio', 'net_debt_ebitda', 'interest_cover', 'min_cash')),
  threshold  numeric(16,2) NOT NULL,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loan_covenants_company ON loan_covenants (company_id);
CREATE TABLE IF NOT EXISTS covenant_certificates (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  as_of       date NOT NULL,
  lender      text NOT NULL DEFAULT '',
  data        jsonb NOT NULL,
  document_id integer REFERENCES documents(id) ON DELETE SET NULL,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
