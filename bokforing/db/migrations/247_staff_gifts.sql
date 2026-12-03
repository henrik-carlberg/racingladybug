-- Personalgåvor: julgåva, jubileumsgåva och minnesgåva med Skatteverkets skattefria beloppsgränser
CREATE TABLE IF NOT EXISTS staff_gifts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('christmas', 'jubilee', 'memorial')),
  given_on    date NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),   -- inklusive moms
  description text NOT NULL DEFAULT '',
  voucher_id  integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_gifts_emp ON staff_gifts(company_id, employee_id, given_on);
