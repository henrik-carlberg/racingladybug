-- Däckhotell: däcksatser per fordon, säsongsförvaring i förskott (intäktsförs per dag), hjulskiften och däckförsäljning 25 %
CREATE TABLE IF NOT EXISTS th_sets (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno       text NOT NULL,
  owner       text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('winter','summer')),
  dims        text NOT NULL DEFAULT '',
  tread_mm    numeric(4,1),
  rack        text NOT NULL DEFAULT '',
  UNIQUE (company_id, regno, kind)
);
CREATE TABLE IF NOT EXISTS th_storages (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  set_id      integer NOT NULL REFERENCES th_sets(id) ON DELETE CASCADE,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL CHECK (ends_on > starts_on),
  net         bigint NOT NULL CHECK (net > 0),
  recognized  bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (set_id, starts_on)
);
CREATE TABLE IF NOT EXISTS th_changes (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  set_id      integer NOT NULL REFERENCES th_sets(id) ON DELETE CASCADE,
  booked_on   date NOT NULL,
  done_on     date,
  change_net  bigint NOT NULL DEFAULT 0,
  tyres_net   bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id)
);
