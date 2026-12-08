-- Podd- och mediaproduktion: annonser (Sverige, EU, utanför EU), sponsring per avsnitt som intäktsförs vid publicering, frilansare med F-skattekontroll
CREATE TABLE IF NOT EXISTS media_ads (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  advertiser  text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('se','eu','world')),
  vat_no      text,
  day         date NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS media_episodes (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title        text NOT NULL,
  sponsor      text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('se','eu','world')),
  vat_no       text,
  net          bigint NOT NULL CHECK (net > 0),
  vat          bigint NOT NULL,
  invoiced_on  date NOT NULL,
  published_on date,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS media_freelancers (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name             text NOT NULL,
  orgnr            text NOT NULL,
  f_tax            boolean NOT NULL DEFAULT false,
  f_tax_checked_on date,
  vat_registered   boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS media_fees (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  freelancer_id integer NOT NULL REFERENCES media_freelancers(id) ON DELETE CASCADE,
  day           date NOT NULL,
  description   text NOT NULL,
  net           bigint NOT NULL CHECK (net > 0),
  vat           bigint NOT NULL,
  voucher_id    integer REFERENCES vouchers(id)
);
