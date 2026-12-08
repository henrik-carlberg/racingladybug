-- Kafferosteri: råkaffe från EU (unionsinternt förvärv 12 %) eller Sverige, rostning med svinn, försäljning av rostat kaffe 12 %
CREATE TABLE IF NOT EXISTS cr_lots (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  supplier    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('eu','se')),
  origin      text NOT NULL DEFAULT '',
  kg          numeric(12,2) NOT NULL CHECK (kg > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS cr_roasts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  profile     text NOT NULL DEFAULT '',
  green_kg    numeric(12,2) NOT NULL CHECK (green_kg > 0),
  roasted_kg  numeric(12,2) NOT NULL CHECK (roasted_kg > 0 AND roasted_kg <= green_kg)
);
CREATE TABLE IF NOT EXISTS cr_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  buyer       text NOT NULL,
  kg          numeric(12,2) NOT NULL CHECK (kg > 0),
  net         bigint NOT NULL CHECK (net > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS cr_roasts_company ON cr_roasts (company_id, day);
