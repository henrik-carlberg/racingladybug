-- Påminnelser om tidrapportering: en påminnelse per anställd och vecka
CREATE TABLE IF NOT EXISTS time_reminders (
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  week        date NOT NULL,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, week)
);
ALTER TABLE users ALTER COLUMN push_prefs SET DEFAULT '{attest,paid,deadline,bank,mention,time}';
-- Bara för de som fortfarande har alla standardnotiser påslagna – den som valt bort notiser får inte en ny utan att välja den
UPDATE users SET push_prefs = array_append(push_prefs, 'time') WHERE NOT ('time' = ANY(push_prefs)) AND push_prefs @> '{attest,paid,deadline,bank,mention}';
