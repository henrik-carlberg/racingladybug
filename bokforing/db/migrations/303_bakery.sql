-- Bageri och konditori: dagskassa butik och café, grossistleveranser med returer och tårtbeställningar med handpenning
CREATE TABLE IF NOT EXISTS bakery_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  shop        bigint NOT NULL DEFAULT 0 CHECK (shop >= 0),
  cafe        bigint NOT NULL DEFAULT 0 CHECK (cafe >= 0),
  other       bigint NOT NULL DEFAULT 0 CHECK (other >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS bakery_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, customer, period)
);
CREATE TABLE IF NOT EXISTS bakery_deliveries (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer      text NOT NULL,
  delivered_on  date NOT NULL,
  net           bigint NOT NULL CHECK (net > 0),
  returned      bigint NOT NULL DEFAULT 0 CHECK (returned >= 0 AND returned <= net),
  invoice_id    integer REFERENCES bakery_invoices(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bakery_orders (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  item        text NOT NULL,
  pickup_on   date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  deposit     bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0 AND deposit <= gross),
  voucher_id  integer REFERENCES vouchers(id),
  picked_on   date,
  no_show_on  date,
  created_at  timestamptz NOT NULL DEFAULT now()
);
