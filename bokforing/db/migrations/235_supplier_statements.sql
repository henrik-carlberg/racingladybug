-- Avstämning mot leverantörers saldobesked
CREATE TABLE IF NOT EXISTS supplier_statement_checks (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  supplier_id    integer NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  statement_date date NOT NULL,
  their_total    bigint NOT NULL,
  our_total      bigint NOT NULL,
  ok             boolean NOT NULL,
  result         jsonb NOT NULL,
  created_by     integer REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_statement_checks_company ON supplier_statement_checks (company_id, supplier_id, statement_date DESC);
