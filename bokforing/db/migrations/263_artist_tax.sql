-- A-SINK: särskild inkomstskatt för utomlands bosatta artister och idrottare
CREATE TABLE IF NOT EXISTS artist_payees (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  kind        text NOT NULL DEFAULT 'artist' CHECK (kind IN ('artist', 'athlete', 'group')),
  country     text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  birth_date  date,
  address     text NOT NULL DEFAULT '',
  tin         text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS artist_payments (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  payee_id      integer NOT NULL REFERENCES artist_payees(id) ON DELETE CASCADE,
  event         text NOT NULL,
  performed_on  date NOT NULL,
  paid_on       date NOT NULL,
  fee           bigint NOT NULL CHECK (fee > 0),           -- ersättning före skatt
  costs_paid    bigint NOT NULL DEFAULT 0 CHECK (costs_paid >= 0),   -- resor och logi betalade av arrangören
  tax           bigint NOT NULL CHECK (tax >= 0),
  exempt_reason text NOT NULL DEFAULT '',
  has_a1        boolean NOT NULL DEFAULT false,            -- intyg om social trygghet i hemlandet: inga svenska arbetsgivaravgifter
  employer_fee  bigint NOT NULL DEFAULT 0 CHECK (employer_fee >= 0),
  period        text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  voucher_id    integer REFERENCES vouchers(id) ON DELETE SET NULL,
  reported_on   date,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS artist_payments_company ON artist_payments (company_id, period);
