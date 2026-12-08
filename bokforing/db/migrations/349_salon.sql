-- Frisörsalong: dagskassa med dricks som skuld, uteblivna besök, produktinköp med inventering och stolhyra med F-skattekontroll
CREATE TABLE IF NOT EXISTS sl_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  services    bigint NOT NULL DEFAULT 0,
  products    bigint NOT NULL DEFAULT 0,
  tips        bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS sl_tips_payroll (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  month       text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, month)
);
CREATE TABLE IF NOT EXISTS sl_noshows (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS sl_counts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  book        bigint NOT NULL,
  counted     bigint NOT NULL CHECK (counted >= 0),
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS sl_chairs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tenant      text NOT NULL,
  orgnr       text NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  start_on    date NOT NULL,
  end_on      date,
  f_tax_checked_on date,
  UNIQUE (company_id, orgnr)
);
CREATE TABLE IF NOT EXISTS sl_chair_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chair_id    integer NOT NULL REFERENCES sl_chairs(id) ON DELETE CASCADE,
  period      text NOT NULL,
  net         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (chair_id, period)
);
