-- Låssmed: utryckning och öppning 25 %, låsbyte i bostad med ROT, tillägg för kväll/natt/helg, låssystem med behörig beställare för nycklar
CREATE TABLE IF NOT EXISTS ls_systems (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  owner       text NOT NULL,
  signatory   text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS ls_keys (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  system_id     integer NOT NULL REFERENCES ls_systems(id) ON DELETE CASCADE,
  holder        text NOT NULL,
  key_no        integer NOT NULL,
  issued_on     date NOT NULL,
  authorized_by text NOT NULL,
  UNIQUE (system_id, key_no)
);
CREATE TABLE IF NOT EXISTS ls_jobs (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('lockout','install','other')),
  pnr          text,
  done_on      date NOT NULL,
  labour       bigint NOT NULL CHECK (labour >= 0),
  material     bigint NOT NULL DEFAULT 0,
  surcharge    integer NOT NULL DEFAULT 0,
  invoiced_on  date,
  rot          bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id),
  CHECK (labour + material > 0)
);
