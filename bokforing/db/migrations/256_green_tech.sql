-- Skattereduktion för installation av grön teknik: avdrag på kundens faktura och begäran om utbetalning
CREATE TABLE IF NOT EXISTS green_tech_jobs (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  invoice_id    integer NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  buyer_name    text NOT NULL,
  buyer_pnr     text NOT NULL,
  category      text NOT NULL CHECK (category IN ('solar', 'storage', 'charging')),
  property      text NOT NULL DEFAULT '',
  installed_on  date NOT NULL,
  cost          bigint NOT NULL CHECK (cost > 0),      -- arbete och material inkl. moms
  reduction     bigint NOT NULL CHECK (reduction > 0),
  paid_on       date,                                   -- kunden har betalat sin del
  requested_on  date,
  voucher_id    integer REFERENCES vouchers(id) ON DELETE SET NULL,
  received_on   date,
  received_voucher_id integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id)
);
