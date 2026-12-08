-- Laddstationer: laddpunkter med investering och bidrag, direktförsäljning, roamingavräkning, el per laddpunkt och årsabonnemang
CREATE TABLE IF NOT EXISTS ev_points (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  location    text NOT NULL DEFAULT '',
  invested    bigint NOT NULL DEFAULT 0,
  grant_amount bigint NOT NULL DEFAULT 0,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS ev_entries (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  point_id    integer NOT NULL REFERENCES ev_points(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('direct','roaming','electricity','invest','grant')),
  operator    text,
  period      text,
  kwh         numeric(12,1),
  amount      bigint NOT NULL CHECK (amount > 0),
  fee         bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS ev_entries_point ON ev_entries (company_id, point_id, day);
CREATE UNIQUE INDEX IF NOT EXISTS ev_roaming_once ON ev_entries (point_id, operator, period) WHERE kind = 'roaming';
CREATE TABLE IF NOT EXISTS ev_subscriptions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  starts_on   date NOT NULL,
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id)
);
