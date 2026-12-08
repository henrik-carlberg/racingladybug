-- Biodling och gårdsbutik: honung 12 %, ljus och pollinering 25 %, samhällen med skörd och kostnad per samhälle
CREATE TABLE IF NOT EXISTS bee_hives (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS bee_harvests (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  hive_id     integer NOT NULL REFERENCES bee_hives(id) ON DELETE CASCADE,
  day         date NOT NULL,
  kg          numeric(10,2) NOT NULL CHECK (kg > 0)
);
CREATE TABLE IF NOT EXISTS bee_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  hive_id     integer REFERENCES bee_hives(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('colony','feed','treatment','equipment')),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS bee_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  honey       bigint NOT NULL DEFAULT 0,
  candles     bigint NOT NULL DEFAULT 0,
  pollination bigint NOT NULL DEFAULT 0,
  customer    text,
  voucher_id  integer REFERENCES vouchers(id)
);
