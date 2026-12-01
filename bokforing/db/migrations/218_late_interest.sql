-- Dröjsmålsränta på sent betalda kundfakturor och räntefakturor
CREATE TABLE IF NOT EXISTS late_interest_settings (
  company_id     integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  reference_rate numeric(5,2) NOT NULL DEFAULT 2.00 CHECK (reference_rate >= -5 AND reference_rate <= 30),  -- Riksbankens referensränta (%)
  margin         numeric(5,2) NOT NULL DEFAULT 8 CHECK (margin >= 0 AND margin <= 50),                      -- räntelagen: referensränta + 8 procentenheter
  min_amount     bigint NOT NULL DEFAULT 10000 CHECK (min_amount >= 0),                                      -- fakturera inte ränta under beloppet (öre)
  include_consumers boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS late_interest_charges (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  invoice_id  integer NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  from_date   date NOT NULL,
  to_date     date NOT NULL,
  amount      bigint NOT NULL CHECK (amount >= 0),
  waived      boolean NOT NULL DEFAULT false,
  interest_invoice_id integer REFERENCES invoices(id) ON DELETE SET NULL,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);
CREATE INDEX IF NOT EXISTS late_interest_charges_invoice ON late_interest_charges (invoice_id);
