-- Kontospecifikationer: avstämning av balanskonton per månad med specifikation, upprättare och granskare
CREATE TABLE IF NOT EXISTS account_spec_accounts (
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  account    integer NOT NULL CHECK (account BETWEEN 1000 AND 2999),
  PRIMARY KEY (company_id, account)
);
CREATE TABLE IF NOT EXISTS account_specs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  account     integer NOT NULL CHECK (account BETWEEN 1000 AND 2999),
  period      text NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  note        text NOT NULL DEFAULT '',
  balance     bigint,          -- huvudbokens saldo när specifikationen signerades (öre, debet +)
  prepared_by integer REFERENCES users(id) ON DELETE SET NULL,
  prepared_at timestamptz,
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  UNIQUE (company_id, account, period)
);
CREATE TABLE IF NOT EXISTS account_spec_lines (
  id          serial PRIMARY KEY,
  spec_id     integer NOT NULL REFERENCES account_specs(id) ON DELETE CASCADE,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  position    integer NOT NULL,
  description text NOT NULL,
  reference   text NOT NULL DEFAULT '',   -- underlag: verifikation, avtal, faktura
  amount      bigint NOT NULL             -- öre, debet + kredit −
);
