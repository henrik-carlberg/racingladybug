-- Skidanläggning: liftkort 6 % per försäljningsdag, säsongskort i förskott december–april, uthyrning och skidskola 25 %, snötillverkning
CREATE TABLE IF NOT EXISTS ski_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  lift        bigint NOT NULL DEFAULT 0,
  rental      bigint NOT NULL DEFAULT 0,
  school      bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS ski_passes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  season      integer NOT NULL,
  holder      text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS ski_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  season      integer NOT NULL,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, season, month)
);
CREATE TABLE IF NOT EXISTS ski_snow (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  hours       numeric(5,2) NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id)
);
