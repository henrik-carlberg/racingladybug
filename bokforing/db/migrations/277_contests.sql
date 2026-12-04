-- Tävlingar och priser: lotteribedömning, priser till kunder och anställda, skatteplikt och redovisning
CREATE TABLE IF NOT EXISTS contests (
  id                serial PRIMARY KEY,
  company_id        integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name              text NOT NULL,
  audience          text NOT NULL CHECK (audience IN ('customers', 'employees', 'public')),
  skill             boolean NOT NULL DEFAULT false,
  purchase_required boolean NOT NULL DEFAULT false,
  starts_on         date NOT NULL,
  ends_on           date NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE TABLE IF NOT EXISTS contest_prizes (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contest_id   integer NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  winner       text NOT NULL,
  pnr          text NOT NULL DEFAULT '',
  employee_id  integer REFERENCES employees(id) ON DELETE SET NULL,
  description  text NOT NULL,
  value        bigint NOT NULL CHECK (value > 0),
  awarded_on   date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id),
  reported_on  date,
  created_at   timestamptz NOT NULL DEFAULT now()
);
