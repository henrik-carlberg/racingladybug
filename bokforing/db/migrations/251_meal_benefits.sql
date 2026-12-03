-- Kost- och bostadsförmån: fria måltider per anställd och månad (schablon) och bostad till marknadsvärde
CREATE TABLE IF NOT EXISTS meal_benefits (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  month       text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  full_days   integer NOT NULL DEFAULT 0 CHECK (full_days BETWEEN 0 AND 31),
  lunches     integer NOT NULL DEFAULT 0 CHECK (lunches BETWEEN 0 AND 62),
  breakfasts  integer NOT NULL DEFAULT 0 CHECK (breakfasts BETWEEN 0 AND 31),
  own_payment bigint NOT NULL DEFAULT 0 CHECK (own_payment >= 0),
  note        text NOT NULL DEFAULT '',
  UNIQUE (employee_id, month)
);
CREATE TABLE IF NOT EXISTS housing_benefits (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id   integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  description   text NOT NULL,
  monthly_value bigint NOT NULL CHECK (monthly_value > 0),   -- marknadshyra
  own_payment   bigint NOT NULL DEFAULT 0 CHECK (own_payment >= 0),
  valid_from    date NOT NULL,
  valid_to      date CHECK (valid_to IS NULL OR valid_to >= valid_from),
  created_at    timestamptz NOT NULL DEFAULT now()
);
