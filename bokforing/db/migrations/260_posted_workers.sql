-- Utsända och gränsgångare: arbete i annat land, A1-intyg och bedömning av socialavgifter och skatt
CREATE TABLE IF NOT EXISTS posted_assignments (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id   integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('posted', 'cross_border')),   -- utsänd från Sverige / bor i annat land
  country       text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  start_on      date NOT NULL,
  end_on        date NOT NULL,
  days_abroad   integer NOT NULL DEFAULT 0 CHECK (days_abroad >= 0),        -- arbetsdagar/vistelsedagar i arbetslandet under en tolvmånadersperiod
  days_in_sweden integer NOT NULL DEFAULT 0 CHECK (days_in_sweden >= 0),    -- dagar i Sverige under utlandsvistelsen (IL 3 kap 10 §)
  taxed_abroad  boolean NOT NULL DEFAULT false,
  foreign_employer_pe boolean NOT NULL DEFAULT false,                       -- lönen belastar fast driftställe i arbetslandet
  a1_from       date,
  a1_to         date,
  a1_reference  text NOT NULL DEFAULT '',
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_on >= start_on)
);
CREATE INDEX IF NOT EXISTS posted_assignments_company ON posted_assignments (company_id, end_on);
