-- Gräsrotsfinansiering: kampanjer (belöning, gåva, lån, aktier) och avräkning mot plattformens utbetalning
CREATE TABLE IF NOT EXISTS crowd_campaigns (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  platform        text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('reward','donation','loan','equity')),
  vat_rate        integer NOT NULL DEFAULT 25 CHECK (vat_rate IN (0,6,12,25)),
  goal            bigint NOT NULL DEFAULT 0 CHECK (goal >= 0),
  ends_on         date NOT NULL,
  interest_pct    numeric(5,2) NOT NULL DEFAULT 0,
  term_months     integer NOT NULL DEFAULT 0,
  quota_value     bigint NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crowd_settlements (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  campaign_id     integer NOT NULL UNIQUE REFERENCES crowd_campaigns(id) ON DELETE CASCADE,
  raised          bigint NOT NULL CHECK (raised > 0),
  fee             bigint NOT NULL DEFAULT 0 CHECK (fee >= 0),
  fee_vat         bigint NOT NULL DEFAULT 0 CHECK (fee_vat >= 0),
  payout          bigint NOT NULL,
  shares          integer NOT NULL DEFAULT 0,
  paid_on         date NOT NULL,
  voucher_id      integer REFERENCES vouchers(id),
  delivered_on    date
);
