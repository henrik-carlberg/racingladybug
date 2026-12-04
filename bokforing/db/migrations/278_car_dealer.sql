-- Bilhandel: lagerbilar som momsbil eller VMB-bil, kostnader per bil och försäljning med marginal
CREATE TABLE IF NOT EXISTS dealer_cars (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno         text NOT NULL,
  model         text NOT NULL,
  scheme        text NOT NULL CHECK (scheme IN ('vmb', 'vat')),
  trade_in      boolean NOT NULL DEFAULT false,
  bought_on     date NOT NULL,
  purchase      bigint NOT NULL CHECK (purchase > 0),
  purchase_vat  bigint NOT NULL DEFAULT 0 CHECK (purchase_vat >= 0),
  voucher_id    integer REFERENCES vouchers(id),
  sold_on       date,
  buyer         text,
  price         bigint,
  sale_vat      bigint,
  sale_voucher_id integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, regno, bought_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS dealer_cars_in_stock ON dealer_cars(company_id, regno) WHERE sold_on IS NULL;
CREATE TABLE IF NOT EXISTS dealer_car_costs (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  car_id       integer NOT NULL REFERENCES dealer_cars(id) ON DELETE CASCADE,
  description  text NOT NULL,
  net          bigint NOT NULL CHECK (net > 0),
  vat          bigint NOT NULL DEFAULT 0 CHECK (vat >= 0),
  spent_on     date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id)
);
