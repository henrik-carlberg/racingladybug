-- Inspelningsstudio och podd: studiotimmar, timpaket, poddar med sponsring per avsnitt och produktionskostnader
CREATE TABLE IF NOT EXISTS rs_packages (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  client      text NOT NULL,
  hours       numeric(8,1) NOT NULL CHECK (hours > 0),
  used        numeric(8,1) NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= hours),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  sold_on     date NOT NULL
);
CREATE TABLE IF NOT EXISTS rs_sessions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  client      text NOT NULL,
  day         date NOT NULL,
  hours       numeric(8,1) NOT NULL CHECK (hours > 0),
  net         bigint NOT NULL CHECK (net >= 0),
  package_id  integer REFERENCES rs_packages(id)
);
CREATE INDEX IF NOT EXISTS rs_sessions_company ON rs_sessions (company_id, day);
CREATE TABLE IF NOT EXISTS rs_shows (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS rs_sponsors (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  show_id      integer NOT NULL REFERENCES rs_shows(id) ON DELETE CASCADE,
  sponsor      text NOT NULL,
  episode      text NOT NULL,
  gross        bigint NOT NULL CHECK (gross > 0),
  net          bigint NOT NULL,
  paid_on      date NOT NULL,
  published_on date,
  UNIQUE (show_id, sponsor, episode)
);
CREATE TABLE IF NOT EXISTS rs_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  show_id     integer NOT NULL REFERENCES rs_shows(id) ON DELETE CASCADE,
  what        text NOT NULL,
  net         bigint NOT NULL CHECK (net >= 0),
  day         date NOT NULL
);
