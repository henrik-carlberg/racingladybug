-- Föräldralön (utfyllnad enligt kollektivavtal) räknad ur registrerad föräldraledighet
CREATE TABLE IF NOT EXISTS parental_pay_rules (
  company_id            integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  percent               numeric(5,2) NOT NULL DEFAULT 10 CHECK (percent > 0 AND percent <= 100),
  max_months            numeric(5,2) NOT NULL DEFAULT 6 CHECK (max_months > 0 AND max_months <= 36),
  min_employment_months integer NOT NULL DEFAULT 12 CHECK (min_employment_months >= 0),
  salary_cap            bigint
);
