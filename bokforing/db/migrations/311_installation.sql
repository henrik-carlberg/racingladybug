-- Installationsfirma (el och VVS): serviceordrar med timmar, material och resor, ROT eller omvänd byggmoms, pågående arbeten
CREATE TABLE IF NOT EXISTS inst_orders (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('private','builder','business')),
  property     text NOT NULL DEFAULT '',
  pnr          text CHECK (pnr IS NULL OR pnr ~ '^\d{12}$'),
  rate         bigint NOT NULL CHECK (rate > 0),
  markup_pct   integer NOT NULL DEFAULT 0 CHECK (markup_pct BETWEEN 0 AND 200),
  created_on   date NOT NULL,
  invoiced_on  date,
  net          bigint,
  vat          bigint,
  rot          bigint,
  voucher_id   integer REFERENCES vouchers(id),
  CHECK (kind <> 'private' OR pnr IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS inst_lines (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_id     integer NOT NULL REFERENCES inst_orders(id) ON DELETE CASCADE,
  day          date NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('hours','material','travel')),
  description  text NOT NULL DEFAULT '',
  qty          numeric(8,2) NOT NULL DEFAULT 0,
  amount       bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  on_call      boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS inst_lines_order ON inst_lines (order_id);
CREATE TABLE IF NOT EXISTS inst_wip (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month       text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  value       bigint NOT NULL,
  delta       bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, month)
);
