-- Kompetensmatris: kompetenser, roller med krav och anställdas nivåer (eller utbildning/certifikat som ger kompetensen)
CREATE TABLE IF NOT EXISTS competencies (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name           text NOT NULL,
  training_title text NOT NULL DEFAULT '',   -- utbildning/certifikat med denna titel ger kompetensen (nivå 2) så länge det gäller
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS competence_roles (
  id         serial PRIMARY KEY,
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name       text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS role_requirements (
  role_id       integer NOT NULL REFERENCES competence_roles(id) ON DELETE CASCADE,
  competency_id integer NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
  min_level     smallint NOT NULL DEFAULT 2 CHECK (min_level BETWEEN 1 AND 3),
  PRIMARY KEY (role_id, competency_id)
);
CREATE TABLE IF NOT EXISTS employee_roles (
  employee_id integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  role_id     integer NOT NULL REFERENCES competence_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (employee_id, role_id)
);
CREATE TABLE IF NOT EXISTS employee_competencies (
  employee_id   integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  competency_id integer NOT NULL REFERENCES competencies(id) ON DELETE CASCADE,
  level         smallint NOT NULL CHECK (level BETWEEN 1 AND 3),
  valid_until   date,
  PRIMARY KEY (employee_id, competency_id)
);
