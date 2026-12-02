-- Semesterplanering: hur många som högst får vara lediga samma vecka
CREATE TABLE IF NOT EXISTS vacation_planning (
  company_id integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  max_away   integer NOT NULL DEFAULT 1 CHECK (max_away BETWEEN 1 AND 1000)
);
