-- Apotek: dagskassa med receptbelagt (momsfritt med avdragsrätt), receptfritt och handelsvaror, regionens del och avräkning
CREATE TABLE IF NOT EXISTS pharmacy_days (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day          date NOT NULL,
  rx_patient   bigint NOT NULL DEFAULT 0 CHECK (rx_patient >= 0),
  rx_region    bigint NOT NULL DEFAULT 0 CHECK (rx_region >= 0),
  otc          bigint NOT NULL DEFAULT 0 CHECK (otc >= 0),
  goods        bigint NOT NULL DEFAULT 0 CHECK (goods >= 0),
  rx_cost      bigint NOT NULL DEFAULT 0 CHECK (rx_cost >= 0),
  otc_cost     bigint NOT NULL DEFAULT 0 CHECK (otc_cost >= 0),
  goods_cost   bigint NOT NULL DEFAULT 0 CHECK (goods_cost >= 0),
  voucher_id   integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS pharmacy_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period      text NOT NULL,
  expected    bigint NOT NULL,
  amount      bigint NOT NULL CHECK (amount >= 0),
  paid_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, period)
);
