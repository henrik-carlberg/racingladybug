-- Stuguthyrning: vistelser med 12 % moms inkl. städning, deposition som skuld, plattformsprovision med omvänd moms, skadeersättning och beläggning per stuga
CREATE TABLE IF NOT EXISTS cb_cabins (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS cb_stays (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  cabin_id     integer NOT NULL REFERENCES cb_cabins(id) ON DELETE CASCADE,
  guest        text NOT NULL,
  arrival      date NOT NULL,
  departure    date NOT NULL,
  rent         bigint NOT NULL CHECK (rent > 0),
  cleaning     bigint NOT NULL DEFAULT 0,
  deposit      bigint NOT NULL DEFAULT 0,
  platform     text,
  commission   bigint NOT NULL DEFAULT 0,
  paid_on      date NOT NULL,
  bank_account integer NOT NULL,
  settled_on   date,
  damage       bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id),
  CHECK (departure > arrival)
);
CREATE INDEX IF NOT EXISTS cb_stays_cabin ON cb_stays (cabin_id, arrival);
