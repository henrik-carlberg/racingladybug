-- Snickeri och möbeltillverkning: kundorder med förskott, material och timmar som pågående arbete, lager och svinn
CREATE TABLE IF NOT EXISTS sn_orders (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  title        text NOT NULL,
  price        bigint NOT NULL CHECK (price > 0),
  advance      bigint NOT NULL DEFAULT 0 CHECK (advance >= 0),
  material     bigint NOT NULL DEFAULT 0 CHECK (material >= 0),
  work         bigint NOT NULL DEFAULT 0 CHECK (work >= 0),
  hours        numeric(10,1) NOT NULL DEFAULT 0,
  due_on       date NOT NULL,
  last_on      date,
  delivered_on date,
  CHECK (advance <= price)
);
CREATE INDEX IF NOT EXISTS sn_orders_company ON sn_orders (company_id, delivered_on);
CREATE TABLE IF NOT EXISTS sn_moves (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('purchase','issue','waste')),
  order_id    integer REFERENCES sn_orders(id) ON DELETE CASCADE,
  what        text NOT NULL,
  amount      bigint NOT NULL,
  day         date NOT NULL
);
CREATE INDEX IF NOT EXISTS sn_moves_company ON sn_moves (company_id, day);
