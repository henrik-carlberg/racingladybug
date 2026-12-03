-- Sjukvårdsförsäkring: förmånsvärdet är 60 % av premien per anställd
CREATE TABLE IF NOT EXISTS health_insurances (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  insurer       text NOT NULL,
  yearly_premium bigint NOT NULL CHECK (yearly_premium > 0),   -- per anställd
  valid_from    date NOT NULL,
  valid_to      date CHECK (valid_to IS NULL OR valid_to >= valid_from),
  voucher_note  text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS health_insurance_members (
  id           serial PRIMARY KEY,
  insurance_id integer NOT NULL REFERENCES health_insurances(id) ON DELETE CASCADE,
  employee_id  integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  joined_on    date NOT NULL,
  left_on      date CHECK (left_on IS NULL OR left_on >= joined_on),
  UNIQUE (insurance_id, employee_id)
);
