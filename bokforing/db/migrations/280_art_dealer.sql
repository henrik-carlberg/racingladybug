-- Konsthandel och följerätt: egna verk (12 % moms), förmedling i konstnärens namn och inköpta verk med vinstmarginalbeskattning
CREATE TABLE IF NOT EXISTS art_works (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title            text NOT NULL,
  artist           text NOT NULL,
  mode             text NOT NULL CHECK (mode IN ('artist', 'commission', 'own')),
  resale           boolean NOT NULL DEFAULT false,
  protected        boolean NOT NULL DEFAULT true,
  commission_pct   numeric(5,2),
  acquired_on      date NOT NULL,
  purchase         bigint NOT NULL DEFAULT 0 CHECK (purchase >= 0),
  purchase_voucher_id integer REFERENCES vouchers(id),
  sold_on          date,
  buyer            text,
  price            bigint,
  vat              bigint,
  resale_right     bigint,
  artist_share     bigint,
  sale_voucher_id  integer REFERENCES vouchers(id),
  reported_on      date,
  report_voucher_id integer REFERENCES vouchers(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS art_works_company ON art_works(company_id, sold_on);
