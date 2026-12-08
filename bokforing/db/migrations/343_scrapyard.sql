-- Bilskrot: inköp av fordon (privat utan moms, företag med moms), mottagningsavgift 25 %, metallskrot med omvänd
-- skattskyldighet, begagnade delar 25 % och anmälan om skrotning
CREATE TABLE IF NOT EXISTS sy_vehicles (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno        text NOT NULL,
  seller       text NOT NULL,
  company_seller boolean NOT NULL DEFAULT false,
  received_on  date NOT NULL,
  price        bigint NOT NULL DEFAULT 0,
  fee          bigint NOT NULL DEFAULT 0,
  weight_kg    numeric(10,1) NOT NULL CHECK (weight_kg > 0),
  reported_on  date,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS sy_vehicles_open ON sy_vehicles (company_id, regno) WHERE reported_on IS NULL;
CREATE TABLE IF NOT EXISTS sy_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('scrap','part')),
  buyer       text NOT NULL,
  vat_no      text,
  item        text NOT NULL DEFAULT '',
  kg          numeric(10,1),
  amount      bigint NOT NULL CHECK (amount > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
