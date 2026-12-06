-- Blomsterbutik: dagskassa för butik och binderi, förmedlade ordrar via blomsternätverk och svinn
CREATE TABLE IF NOT EXISTS florist_days (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day          date NOT NULL,
  store        bigint NOT NULL DEFAULT 0 CHECK (store >= 0),
  arrangement  bigint NOT NULL DEFAULT 0 CHECK (arrangement >= 0),
  voucher_id   integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS florist_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  debt        bigint NOT NULL,
  receivable  bigint NOT NULL,
  fee         bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, period)
);
CREATE TABLE IF NOT EXISTS florist_network_orders (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('out', 'in')),
  ref            text NOT NULL,
  recipient      text NOT NULL,
  order_on       date NOT NULL,
  gross          bigint NOT NULL CHECK (gross > 0),
  commission     bigint NOT NULL DEFAULT 0 CHECK (commission >= 0),
  settlement_id  integer REFERENCES florist_settlements(id),
  voucher_id     integer REFERENCES vouchers(id),
  UNIQUE (company_id, kind, ref)
);
CREATE TABLE IF NOT EXISTS florist_waste (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  cost        bigint NOT NULL CHECK (cost > 0),
  note        text NOT NULL DEFAULT '',
  voucher_id  integer REFERENCES vouchers(id)
);
