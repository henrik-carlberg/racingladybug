-- Stipendier: fonder med ändamål och utdelade stipendier med skattebedömning
CREATE TABLE IF NOT EXISTS scholarship_funds (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  purpose         text NOT NULL,
  capital         bigint NOT NULL CHECK (capital >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS scholarships (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  fund_id         integer NOT NULL REFERENCES scholarship_funds(id) ON DELETE CASCADE,
  recipient       text NOT NULL,
  pnr             text NOT NULL DEFAULT '',
  amount          bigint NOT NULL CHECK (amount > 0),
  decided_on      date NOT NULL,
  minutes_ref     text NOT NULL,
  for_education   boolean NOT NULL DEFAULT false,
  periodic        boolean NOT NULL DEFAULT false,
  counter_performance boolean NOT NULL DEFAULT false,
  from_employer   boolean NOT NULL DEFAULT false,
  verdict         text NOT NULL CHECK (verdict IN ('tax_free','taxable','salary')),
  voucher_id      integer REFERENCES vouchers(id),
  reported_on     date,
  created_at      timestamptz NOT NULL DEFAULT now()
);
