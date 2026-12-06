-- Bilverkstad: arbetsordrar med arbete och reservdelar, pågående arbete som tillgång och garantiarbeten mot tillverkaren
CREATE TABLE IF NOT EXISTS workshop_orders (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer      text NOT NULL,
  reg_no        text NOT NULL,
  complaint     text NOT NULL DEFAULT '',
  opened_on     date NOT NULL,
  warranty      boolean NOT NULL DEFAULT false,
  finished_on   date,
  delivered_on  date,
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workshop_order_lines (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  order_id     integer NOT NULL REFERENCES workshop_orders(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('labour', 'parts')),
  description  text NOT NULL,
  amount       bigint NOT NULL CHECK (amount > 0),
  cost         bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),
  used_on      date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workshop_order_lines_order ON workshop_order_lines (order_id);
