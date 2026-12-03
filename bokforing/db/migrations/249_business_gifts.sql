-- Affärsgåvor och representation med avdragsgränser för kostnad och moms
CREATE TABLE IF NOT EXISTS business_gifts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('gift', 'meal', 'event', 'snack')),
  given_on    date NOT NULL,
  customer_id integer REFERENCES customers(id) ON DELETE SET NULL,
  recipient   text NOT NULL DEFAULT '',
  persons     integer NOT NULL DEFAULT 1 CHECK (persons BETWEEN 1 AND 10000),
  amount_net  bigint NOT NULL CHECK (amount_net > 0),
  vat         bigint NOT NULL DEFAULT 0 CHECK (vat >= 0),
  description text NOT NULL DEFAULT '',
  voucher_id  integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS business_gifts_company ON business_gifts(company_id, given_on);
