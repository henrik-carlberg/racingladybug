-- Insamlingar (90-konto) och registreringslotterier för allmännyttiga föreningar
CREATE TABLE IF NOT EXISTS fundraising_years (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year            integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  total_income    bigint NOT NULL DEFAULT 0 CHECK (total_income >= 0),
  purpose_paid    bigint NOT NULL DEFAULT 0 CHECK (purpose_paid >= 0),
  fundraising_costs bigint NOT NULL DEFAULT 0 CHECK (fundraising_costs >= 0),
  admin_costs     bigint NOT NULL DEFAULT 0 CHECK (admin_costs >= 0),
  account_90      text NOT NULL DEFAULT '',
  report_due      date,
  reported_on     date,
  PRIMARY KEY (company_id, year)
);
CREATE TABLE IF NOT EXISTS lottery_registrations (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  municipality    text NOT NULL,
  reference       text NOT NULL DEFAULT '',
  valid_from      date NOT NULL,
  valid_to        date NOT NULL,
  controller      text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS lotteries (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  registration_id integer NOT NULL REFERENCES lottery_registrations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  drawn_on        date NOT NULL,
  stakes          bigint NOT NULL CHECK (stakes >= 0),
  prize_value     bigint NOT NULL CHECK (prize_value >= 0),
  max_cash_prize  bigint NOT NULL DEFAULT 0 CHECK (max_cash_prize >= 0),
  voucher_id      integer REFERENCES vouchers(id),
  reported_on     date,
  created_at      timestamptz NOT NULL DEFAULT now()
);
