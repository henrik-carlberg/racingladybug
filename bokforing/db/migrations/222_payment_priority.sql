-- Betalningsprioritering vid kassabrist: leverantörens prioritet och förfrågningar om anstånd
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS payment_priority text NOT NULL DEFAULT 'normal' CHECK (payment_priority IN ('critical', 'normal', 'low'));
CREATE TABLE IF NOT EXISTS payment_deferrals (
  id                  serial PRIMARY KEY,
  company_id          integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  supplier_invoice_id integer NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
  original_due        date NOT NULL,
  proposed_due        date NOT NULL,
  status              text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'agreed', 'declined')),
  created_by          integer REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_deferrals_company ON payment_deferrals (company_id, status);
