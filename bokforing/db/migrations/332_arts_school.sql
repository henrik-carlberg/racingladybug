-- Dans- och musikskola: terminsavgifter i förskott intäktsförda månadsvis, syskonrabatt, biljetter till uppvisningar 6 %
CREATE TABLE IF NOT EXISTS as_terms (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,
  UNIQUE (company_id, name),
  CHECK (ends_on > starts_on)
);
CREATE TABLE IF NOT EXISTS as_enrollments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  term_id     integer NOT NULL REFERENCES as_terms(id) ON DELETE CASCADE,
  student     text NOT NULL,
  course      text NOT NULL,
  fee         bigint NOT NULL CHECK (fee > 0),
  sibling     boolean NOT NULL DEFAULT false,
  paid_on     date,
  net         bigint,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (term_id, student, course)
);
CREATE TABLE IF NOT EXISTS as_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  term_id     integer NOT NULL REFERENCES as_terms(id) ON DELETE CASCADE,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (term_id, month)
);
CREATE TABLE IF NOT EXISTS as_tickets (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  event       text NOT NULL,
  day         date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  voucher_id  integer REFERENCES vouchers(id)
);
