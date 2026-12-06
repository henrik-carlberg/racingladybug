-- Livsmedelsbutik: dagskassa 12/25 %, pant utanför momsen och spel- och paketombud
CREATE TABLE IF NOT EXISTS grocery_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  food        bigint NOT NULL DEFAULT 0 CHECK (food >= 0),
  other       bigint NOT NULL DEFAULT 0 CHECK (other >= 0),
  pant_in     bigint NOT NULL DEFAULT 0 CHECK (pant_in >= 0),
  pant_out    bigint NOT NULL DEFAULT 0 CHECK (pant_out >= 0),
  stakes      bigint NOT NULL DEFAULT 0 CHECK (stakes >= 0),
  payouts     bigint NOT NULL DEFAULT 0 CHECK (payouts >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS grocery_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('pant', 'agent')),
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  amount_in   bigint NOT NULL,
  amount_out  bigint NOT NULL,
  commission  bigint NOT NULL DEFAULT 0,
  parcel      bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, kind, period)
);
