-- Ridskola och stall: terminsavgifter som intäktsförs över terminen, inackordering med tillägg, foder och strö
CREATE TABLE IF NOT EXISTS ride_terms (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  starts      date NOT NULL,
  ends        date NOT NULL CHECK (ends >= starts),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS ride_enrollments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  term_id     integer NOT NULL REFERENCES ride_terms(id) ON DELETE CASCADE,
  rider       text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  invoiced_on date NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (term_id, rider)
);
CREATE TABLE IF NOT EXISTS ride_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  term_id     integer NOT NULL REFERENCES ride_terms(id) ON DELETE CASCADE,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (term_id, month)
);
CREATE TABLE IF NOT EXISTS ride_horses (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  owner       text NOT NULL,
  fee         bigint NOT NULL CHECK (fee > 0),
  starts      date NOT NULL,
  ends        date,
  left_on     date,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS ride_livery_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  horse_id    integer NOT NULL REFERENCES ride_horses(id) ON DELETE CASCADE,
  month       text NOT NULL,
  gross       bigint NOT NULL,
  vat         bigint NOT NULL,
  invoiced_on date NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (horse_id, month)
);
CREATE TABLE IF NOT EXISTS ride_extras (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  horse_id    integer NOT NULL REFERENCES ride_horses(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  invoice_id  integer REFERENCES ride_livery_invoices(id)
);
CREATE TABLE IF NOT EXISTS ride_feed (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  horse_id    integer REFERENCES ride_horses(id) ON DELETE SET NULL,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
