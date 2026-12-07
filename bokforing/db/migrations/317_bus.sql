-- Bussbolag: beställningsresor med 6 % moms, indexreglerad avtalstrafik och kostnader per buss
CREATE TABLE IF NOT EXISTS bus_vehicles (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  reg         text NOT NULL,
  name        text NOT NULL DEFAULT '',
  UNIQUE (company_id, reg)
);
CREATE TABLE IF NOT EXISTS bus_trips (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id   integer NOT NULL REFERENCES bus_vehicles(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  day          date NOT NULL,
  km           integer NOT NULL CHECK (km >= 0),
  driver_hours numeric(5,2) NOT NULL CHECK (driver_hours > 0),
  net          bigint NOT NULL CHECK (net > 0),
  vat          bigint,
  invoiced_on  date,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS bus_contracts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  base        bigint NOT NULL CHECK (base > 0),
  base_index  numeric(10,2) NOT NULL CHECK (base_index > 0)
);
CREATE TABLE IF NOT EXISTS bus_contract_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id integer NOT NULL REFERENCES bus_contracts(id) ON DELETE CASCADE,
  period      text NOT NULL,
  index_value numeric(10,2) NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (contract_id, period)
);
CREATE TABLE IF NOT EXISTS bus_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id  integer NOT NULL REFERENCES bus_vehicles(id) ON DELETE CASCADE,
  day         date NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('fuel','maintenance')),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
