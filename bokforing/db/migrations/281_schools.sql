-- Friskola och förskola: skolpeng per elev och månad med 6 % momskompensation
CREATE TABLE IF NOT EXISTS school_units (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name          text NOT NULL,
  form          text NOT NULL CHECK (form IN ('preschool', 'school', 'leisure')),
  municipality  text NOT NULL,
  rate          bigint NOT NULL CHECK (rate > 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS school_months (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  unit_id       integer NOT NULL REFERENCES school_units(id) ON DELETE CASCADE,
  period        text NOT NULL,
  pupils        integer NOT NULL CHECK (pupils >= 0),
  amount        bigint NOT NULL CHECK (amount >= 0),
  compensation  bigint NOT NULL CHECK (compensation >= 0),
  received_on   date NOT NULL,
  voucher_id    integer REFERENCES vouchers(id),
  UNIQUE (unit_id, period)
);
