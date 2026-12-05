-- Marina och båtplatser: platser, säsongsavgifter som periodiseras, depositioner och kö
CREATE TABLE IF NOT EXISTS berths (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('summer', 'winter')),
  length_dm   integer,
  price       bigint NOT NULL CHECK (price > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS berth_leases (
  id                 serial PRIMARY KEY,
  company_id         integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  berth_id           integer NOT NULL REFERENCES berths(id) ON DELETE CASCADE,
  season             integer NOT NULL,
  tenant             text NOT NULL,
  net                bigint NOT NULL CHECK (net > 0),
  vat                bigint NOT NULL CHECK (vat >= 0),
  deposit            bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  invoiced_on        date NOT NULL,
  paid_on            date,
  recognized         bigint NOT NULL DEFAULT 0 CHECK (recognized >= 0),
  deposit_returned_on date,
  voucher_id         integer REFERENCES vouchers(id),
  UNIQUE (berth_id, season)
);
CREATE TABLE IF NOT EXISTS marina_queue (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  joined_on       date NOT NULL,
  last_paid_year  integer,
  created_at      timestamptz NOT NULL DEFAULT now()
);
