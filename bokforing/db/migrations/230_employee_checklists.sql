-- Checklistor när någon börjar eller slutar: manuella punkter bockas av här, övriga kontrolleras mot registren
CREATE TABLE IF NOT EXISTS employee_checklists (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('start', 'end')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, kind)
);
CREATE INDEX IF NOT EXISTS employee_checklists_company ON employee_checklists (company_id);
CREATE TABLE IF NOT EXISTS employee_checklist_items (
  checklist_id integer NOT NULL REFERENCES employee_checklists(id) ON DELETE CASCADE,
  key          text NOT NULL,
  done_at      timestamptz,
  done_by      integer REFERENCES users(id) ON DELETE SET NULL,
  note         text NOT NULL DEFAULT '',
  PRIMARY KEY (checklist_id, key)
);
