-- Catering: beställningar med mat 12 % och drycker/utrustning 25 %, handpenning som förskott, råvarukostnad per evenemang, förlorad utrustning
CREATE TABLE IF NOT EXISTS cat_events (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer        text NOT NULL,
  event_date      date NOT NULL,
  guests          integer NOT NULL CHECK (guests > 0),
  food            bigint NOT NULL DEFAULT 0 CHECK (food >= 0),
  drinks          bigint NOT NULL DEFAULT 0 CHECK (drinks >= 0),
  equipment       bigint NOT NULL DEFAULT 0 CHECK (equipment >= 0),
  deposit_pct     integer NOT NULL DEFAULT 0 CHECK (deposit_pct BETWEEN 0 AND 100),
  deposit_gross   bigint NOT NULL DEFAULT 0,
  deposit_vat12   bigint NOT NULL DEFAULT 0,
  deposit_vat25   bigint NOT NULL DEFAULT 0,
  deposit_paid_on date,
  invoiced_on     date,
  food_cost       bigint NOT NULL DEFAULT 0,
  voucher_id      integer REFERENCES vouchers(id),
  created_on      date NOT NULL
);
CREATE TABLE IF NOT EXISTS cat_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  event_id    integer NOT NULL REFERENCES cat_events(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS cat_losses (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  event_id    integer NOT NULL REFERENCES cat_events(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  voucher_id  integer REFERENCES vouchers(id)
);
