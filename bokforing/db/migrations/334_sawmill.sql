-- Sågverk: timmerköp per m³fub efter inmätning (25 % eller utan moms från privat säljare), sågning med utbyte, försäljning av trävaror och biprodukter
CREATE TABLE IF NOT EXISTS sw_deliveries (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  seller       text NOT NULL,
  registered   boolean NOT NULL,
  delivered_on date NOT NULL,
  measured_on  date,
  m3           numeric(12,2),
  price        bigint,
  net          bigint,
  vat          bigint,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS sw_batches (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  logs_m3     numeric(12,2) NOT NULL CHECK (logs_m3 > 0),
  sawn_m3     numeric(12,2) NOT NULL CHECK (sawn_m3 > 0)
);
CREATE TABLE IF NOT EXISTS sw_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product     text NOT NULL CHECK (product IN ('sawn','chips','sawdust','bark')),
  buyer       text NOT NULL,
  m3          numeric(12,2) NOT NULL CHECK (m3 > 0),
  net         bigint NOT NULL CHECK (net > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
