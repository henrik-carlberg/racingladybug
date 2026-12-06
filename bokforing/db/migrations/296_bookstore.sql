-- Bokhandel och förlag: dagskassa med 6 % på böcker, förlagsförsäljning med returrätt och reserv för returer
CREATE TABLE IF NOT EXISTS book_store_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  books       bigint NOT NULL DEFAULT 0 CHECK (books >= 0),
  other       bigint NOT NULL DEFAULT 0 CHECK (other >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day),
  CHECK (books + other > 0)
);
CREATE TABLE IF NOT EXISTS book_trade_invoices (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  store         text NOT NULL,
  invoiced_on   date NOT NULL,
  net           bigint NOT NULL CHECK (net > 0),
  vat           bigint NOT NULL CHECK (vat >= 0),
  return_pct    integer NOT NULL CHECK (return_pct BETWEEN 0 AND 100),
  reserve       bigint NOT NULL CHECK (reserve >= 0),
  returned      bigint NOT NULL DEFAULT 0 CHECK (returned >= 0),
  released      bigint NOT NULL DEFAULT 0 CHECK (released >= 0),
  closed_on     date,
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (returned <= net)
);
CREATE TABLE IF NOT EXISTS book_reserve_reviews (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  quarter     text NOT NULL CHECK (quarter ~ '^\d{4}-Q[1-4]$'),
  released    bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, quarter)
);
