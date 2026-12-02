-- Kundundersökning (NPS): enkät efter betald faktura eller manuellt, svar via publik länk och uppföljning av missnöjda kunder
CREATE TABLE IF NOT EXISTS nps_settings (
  company_id integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  enabled    boolean NOT NULL DEFAULT false,      -- skicka automatiskt efter betald faktura
  delay_days integer NOT NULL DEFAULT 3 CHECK (delay_days BETWEEN 0 AND 60),
  min_days_between integer NOT NULL DEFAULT 90 CHECK (min_days_between BETWEEN 7 AND 730),
  question   text NOT NULL DEFAULT 'Hur troligt är det att du skulle rekommendera oss till en vän eller kollega?'
);
CREATE TABLE IF NOT EXISTS nps_surveys (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id   integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  invoice_id    integer REFERENCES invoices(id) ON DELETE SET NULL,
  token         text NOT NULL UNIQUE,
  email         text NOT NULL,
  sent_at       timestamptz NOT NULL DEFAULT now(),
  score         smallint CHECK (score BETWEEN 0 AND 10),
  comment       text NOT NULL DEFAULT '',
  answered_at   timestamptz,
  followed_up_at timestamptz,
  follow_up_note text NOT NULL DEFAULT '',
  followed_up_by integer REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS nps_surveys_company ON nps_surveys (company_id, customer_id);
