-- Plantskola: odlingspartier till tillverkningskostnad, svinn, förbeställningar med förskott och plantering med RUT
CREATE TABLE IF NOT EXISTS np_lots (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  started_on  date NOT NULL,
  qty         integer NOT NULL CHECK (qty > 0),
  left_qty    integer NOT NULL CHECK (left_qty >= 0),
  wasted      integer NOT NULL DEFAULT 0,
  value       bigint NOT NULL DEFAULT 0,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS np_orders (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  lot_id       integer NOT NULL REFERENCES np_lots(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  qty          integer NOT NULL CHECK (qty > 0),
  gross        bigint NOT NULL CHECK (gross > 0),
  deposit      bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  ordered_on   date NOT NULL,
  deliver_on   date NOT NULL,
  delivered_on date,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS np_plantings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  lot_id      integer REFERENCES np_lots(id) ON DELETE SET NULL,
  customer    text NOT NULL,
  pnr         text,
  qty         integer NOT NULL DEFAULT 0,
  labour      bigint NOT NULL CHECK (labour > 0),
  plants      bigint NOT NULL DEFAULT 0,
  rut         bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS np_plantings_pnr ON np_plantings (company_id, pnr, day);
