-- Bensinstation och biltvätt: dagskassa med drivmedel i kommission, månadsavräkning med oljebolaget, tvättkort och pumpmätare
CREATE TABLE IF NOT EXISTS fs_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  fuel        bigint NOT NULL DEFAULT 0 CHECK (fuel >= 0),
  liters      numeric(12,1) NOT NULL DEFAULT 0 CHECK (liters >= 0),
  food        bigint NOT NULL DEFAULT 0 CHECK (food >= 0),
  goods       bigint NOT NULL DEFAULT 0 CHECK (goods >= 0),
  wash        bigint NOT NULL DEFAULT 0 CHECK (wash >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS fs_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period      text NOT NULL,
  fuel        bigint NOT NULL,
  commission  bigint NOT NULL CHECK (commission >= 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, period)
);
CREATE TABLE IF NOT EXISTS fs_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  washes      integer NOT NULL CHECK (washes BETWEEN 2 AND 100),
  used        integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= washes),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fs_pumps (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  reading     numeric(14,1) NOT NULL CHECK (reading >= 0),
  read_on     date NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS fs_readings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  pump_id     integer NOT NULL REFERENCES fs_pumps(id) ON DELETE CASCADE,
  day         date NOT NULL,
  reading     numeric(14,1) NOT NULL,
  liters      numeric(12,1) NOT NULL CHECK (liters >= 0)
);
CREATE INDEX IF NOT EXISTS fs_readings_company ON fs_readings (company_id, day);
