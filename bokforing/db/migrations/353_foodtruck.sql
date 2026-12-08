-- Foodtruck och glassbar: platser och evenemang med avgift, dagskassa per plats, råvarulager med svinn och inventering
CREATE TABLE IF NOT EXISTS fk_places (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  fee_kind    text NOT NULL CHECK (fee_kind IN ('fixed','share','none')),
  fixed_fee   bigint NOT NULL DEFAULT 0,
  share       integer NOT NULL DEFAULT 0,
  fee_paid_on date,
  fee_net     bigint,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS fk_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  place_id    integer NOT NULL REFERENCES fk_places(id) ON DELETE CASCADE,
  day         date NOT NULL,
  food        bigint NOT NULL DEFAULT 0,
  goods       bigint NOT NULL DEFAULT 0,
  net         bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (place_id, day)
);
CREATE TABLE IF NOT EXISTS fk_stock (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('purchase','waste','count')),
  what        text NOT NULL DEFAULT '',
  amount      bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS fk_stock_company ON fk_stock (company_id, day);
