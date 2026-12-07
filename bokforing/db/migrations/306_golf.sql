-- Golfanläggning: årsavgifter som intäktsförs över säsongen, dagskassa med greenfee och range 6 %, shop och bilar 25 %
CREATE TABLE IF NOT EXISTS golf_memberships (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member       text NOT NULL,
  year         integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  gross        bigint NOT NULL CHECK (gross > 0),
  net          bigint NOT NULL,
  vat          bigint NOT NULL,
  invoiced_on  date NOT NULL,
  paid_on      date,
  voucher_id   integer REFERENCES vouchers(id),
  UNIQUE (company_id, member, year)
);
CREATE TABLE IF NOT EXISTS golf_season_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  month       integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, year, month)
);
CREATE TABLE IF NOT EXISTS golf_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  greenfee    bigint NOT NULL DEFAULT 0 CHECK (greenfee >= 0),
  range       bigint NOT NULL DEFAULT 0 CHECK (range >= 0),
  shop        bigint NOT NULL DEFAULT 0 CHECK (shop >= 0),
  carts       bigint NOT NULL DEFAULT 0 CHECK (carts >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
