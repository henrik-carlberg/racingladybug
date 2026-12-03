-- Plattformsoperatörers rapportering (DAC7): säljare, ersättning per kvartal och årlig rapport
CREATE TABLE IF NOT EXISTS platform_settings (
  company_id integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  eur_rate   numeric(8,4) NOT NULL DEFAULT 11.0 CHECK (eur_rate > 0)
);
CREATE TABLE IF NOT EXISTS platform_sellers (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  entity      boolean NOT NULL DEFAULT false,
  tin         text NOT NULL DEFAULT '',
  vat_no      text NOT NULL DEFAULT '',
  birth_date  date,
  address     text NOT NULL DEFAULT '',
  country     text NOT NULL DEFAULT 'SE' CHECK (country ~ '^[A-Z]{2}$'),
  iban        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_sales (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  seller_id     integer NOT NULL REFERENCES platform_sellers(id) ON DELETE CASCADE,
  year          integer NOT NULL,
  quarter       integer NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  activity      text NOT NULL CHECK (activity IN ('goods', 'services', 'rental', 'transport')),
  consideration bigint NOT NULL CHECK (consideration >= 0),   -- SEK öre
  fees          bigint NOT NULL DEFAULT 0 CHECK (fees >= 0),
  activities    integer NOT NULL CHECK (activities >= 0),
  UNIQUE (seller_id, year, quarter, activity)
);
CREATE TABLE IF NOT EXISTS platform_reports (
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  filed_on    date NOT NULL,
  reference   text NOT NULL DEFAULT '',
  PRIMARY KEY (company_id, year)
);
