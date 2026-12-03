-- Anställningsstöd från Arbetsförmedlingen (nystartsjobb, lönebidrag, introduktionsjobb) med rekvisition per månad
CREATE TABLE IF NOT EXISTS employment_supports (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id  integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('nystart', 'lonebidrag', 'introduktion', 'other')),
  decision_ref text NOT NULL DEFAULT '',
  percent      numeric(5,2) NOT NULL CHECK (percent > 0 AND percent <= 100),
  cost_cap     bigint CHECK (cost_cap > 0),        -- högsta lönekostnad per månad som stödet räknas på
  monthly_max  bigint CHECK (monthly_max > 0),     -- högsta stöd per månad
  period_from  date NOT NULL,
  period_to    date NOT NULL CHECK (period_to >= period_from),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employment_supports_co ON employment_supports(company_id, period_to);
CREATE TABLE IF NOT EXISTS employment_support_claims (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  support_id      integer NOT NULL REFERENCES employment_supports(id) ON DELETE CASCADE,
  period          text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  base            bigint NOT NULL,
  amount          bigint NOT NULL CHECK (amount > 0),
  voucher_id      integer REFERENCES vouchers(id) ON DELETE SET NULL,
  paid_on         date,
  paid_voucher_id integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (support_id, period)
);

-- Minnesgåva när anställningen upphör räknas inte mot "en gång"
ALTER TABLE staff_gifts ADD COLUMN IF NOT EXISTS at_termination boolean NOT NULL DEFAULT false;

-- Fler förmåner kan läggas som rad på en lönekörning
ALTER TABLE pay_extra_payouts DROP CONSTRAINT IF EXISTS pay_extra_payouts_kind_check;
ALTER TABLE pay_extra_payouts ADD CONSTRAINT pay_extra_payouts_kind_check
  CHECK (kind IN ('parental', 'wellness', 'gift', 'meal', 'housing', 'staffbuy', 'health', 'parking', 'charging'));
