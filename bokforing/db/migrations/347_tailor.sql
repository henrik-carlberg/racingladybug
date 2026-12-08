-- Skrädderi: beställningar med förskott och provningar, inköpt tyg, leverans och försäljning av plagg som inte hämtats
CREATE TABLE IF NOT EXISTS tl_orders (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('measure','alteration')),
  customer     text NOT NULL,
  garment      text NOT NULL,
  price        bigint NOT NULL CHECK (price > 0),
  deposit      bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  fabric       bigint NOT NULL DEFAULT 0 CHECK (fabric >= 0),
  fittings     integer NOT NULL DEFAULT 0,
  ordered_on   date NOT NULL,
  ready_on     date,
  notice_on    date,
  collected_on date,
  sold_on      date,
  surplus      bigint NOT NULL DEFAULT 0,
  surplus_paid boolean NOT NULL DEFAULT false,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS tl_orders_company ON tl_orders (company_id, collected_on, sold_on);
