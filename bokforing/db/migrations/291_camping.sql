-- Camping och stugby: platser och stugor, bokningar med förskott (12 % moms), intäkt per natt, avbokning och el per mätare
CREATE TABLE IF NOT EXISTS camp_units (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code        text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('pitch', 'cabin', 'season')),
  price       bigint NOT NULL CHECK (price > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS camp_bookings (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  unit_id       integer NOT NULL REFERENCES camp_units(id) ON DELETE CASCADE,
  guest         text NOT NULL,
  arrive        date NOT NULL,
  depart        date NOT NULL,
  gross         bigint NOT NULL CHECK (gross > 0),
  net           bigint NOT NULL CHECK (net > 0),
  vat           bigint NOT NULL CHECK (vat >= 0),
  paid_on       date,
  recognized    bigint NOT NULL DEFAULT 0 CHECK (recognized >= 0),
  cancelled_on  date,
  fee           bigint NOT NULL DEFAULT 0 CHECK (fee >= 0),
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (depart > arrive),
  CHECK (recognized <= net),
  CHECK (fee <= gross)
);
CREATE INDEX IF NOT EXISTS camp_bookings_unit_idx ON camp_bookings (unit_id, arrive);
CREATE TABLE IF NOT EXISTS camp_power (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  booking_id    integer NOT NULL REFERENCES camp_bookings(id) ON DELETE CASCADE,
  reading_from  integer NOT NULL CHECK (reading_from >= 0),
  reading_to    integer NOT NULL,
  kwh_price     bigint NOT NULL CHECK (kwh_price > 0),
  net           bigint NOT NULL CHECK (net >= 0),
  vat           bigint NOT NULL CHECK (vat >= 0),
  read_on       date NOT NULL,
  voucher_id    integer REFERENCES vouchers(id),
  CHECK (reading_to > reading_from)
);
