-- Mervärdesskattegrupp: grupphuvudmannen redovisar momsen för hela gruppen, omsättning mellan medlemmarna är utanför momsen
CREATE TABLE IF NOT EXISTS vat_groups (
  company_id      integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  group_vat_no    text NOT NULL DEFAULT '',
  registered_on   date,
  head_fi_supervised boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vat_group_members (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  orgnr           text NOT NULL,
  fi_supervised   boolean NOT NULL DEFAULT false,
  se_establishment boolean NOT NULL DEFAULT true,
  joined_on       date NOT NULL,
  left_on         date,
  change_reported boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, orgnr)
);
-- Periodens moms per medlem (member_id 0 = grupphuvudmannen själv, hämtas ur bokföringen)
CREATE TABLE IF NOT EXISTS vat_group_returns (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  period          text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  member_id       integer NOT NULL,
  output_vat      bigint NOT NULL DEFAULT 0 CHECK (output_vat >= 0),
  input_vat       bigint NOT NULL DEFAULT 0 CHECK (input_vat >= 0),
  PRIMARY KEY (company_id, period, member_id)
);
