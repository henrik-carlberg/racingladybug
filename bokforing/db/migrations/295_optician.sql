-- Optiker: synundersökning (momsfri vård), glasögon och linser med 25 % moms, glasögonbidrag från regionen och linsabonnemang
CREATE TABLE IF NOT EXISTS optic_sales (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer         text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('exam', 'glasses')),
  sold_on          date NOT NULL,
  gross            bigint NOT NULL CHECK (gross > 0),
  net              bigint NOT NULL CHECK (net > 0),
  vat              bigint NOT NULL CHECK (vat >= 0),
  subsidy          bigint NOT NULL DEFAULT 0 CHECK (subsidy >= 0),
  subsidy_paid_on  date,
  voucher_id       integer REFERENCES vouchers(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (subsidy <= gross)
);
CREATE TABLE IF NOT EXISTS optic_lens_subs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  deliveries  integer NOT NULL CHECK (deliveries BETWEEN 1 AND 24),
  delivered   integer NOT NULL DEFAULT 0 CHECK (delivered >= 0),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (delivered <= deliveries)
);
