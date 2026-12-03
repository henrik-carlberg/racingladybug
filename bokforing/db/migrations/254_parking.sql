-- Parkering vid arbetsplatsen (marknadsvärde) och laddning av elbil (förmån från 1 juli 2026)
CREATE TABLE IF NOT EXISTS parking_spaces (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  label        text NOT NULL,
  market_value bigint NOT NULL CHECK (market_value >= 0),   -- per månad
  employee_id  integer REFERENCES employees(id) ON DELETE SET NULL,
  business_need boolean NOT NULL DEFAULT false,              -- egen bil behövs i tjänsten minst 60 dagar/år eller 300 mil/år
  own_payment  bigint NOT NULL DEFAULT 0 CHECK (own_payment >= 0),
  UNIQUE (company_id, label)
);
CREATE TABLE IF NOT EXISTS charging_sessions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  charged_on  date NOT NULL,
  kwh         numeric(8,2) NOT NULL CHECK (kwh > 0),
  price_per_kwh bigint NOT NULL CHECK (price_per_kwh >= 0),    -- öre per kWh inkl. moms (marknadsvärde)
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS charging_sessions_emp ON charging_sessions(company_id, employee_id, charged_on);
