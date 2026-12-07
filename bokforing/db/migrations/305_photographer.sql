-- Fotograf: uppdrag med handpenning, konstfotografier 12 %, bildlicenser 6/25 % som intäktsförs över licenstiden och uthyrning av utrustning
CREATE TABLE IF NOT EXISTS photo_assignments (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer      text NOT NULL,
  title         text NOT NULL,
  shoot_on      date NOT NULL,
  net           bigint NOT NULL CHECK (net > 0),
  deposit       bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  delivered_on  date,
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS photo_licences (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  title       text NOT NULL,
  advertising boolean NOT NULL DEFAULT false,
  start_on    date NOT NULL,
  months      integer NOT NULL CHECK (months BETWEEN 1 AND 60),
  net         bigint NOT NULL CHECK (net > 0),
  recognized  integer NOT NULL DEFAULT 0 CHECK (recognized >= 0 AND recognized <= months),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS photo_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('art', 'rental')),
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  voucher_id  integer REFERENCES vouchers(id)
);
