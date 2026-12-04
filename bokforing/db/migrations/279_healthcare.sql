-- Vård och tandvård: behandlingar som momsfri vård eller momspliktig estetik, försäljning och årlig jämkning av avdragsandel
CREATE TABLE IF NOT EXISTS care_treatments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  category    text NOT NULL CHECK (category IN ('medical', 'dental', 'aesthetic')),
  price       bigint NOT NULL CHECK (price >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS care_sales (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  treatment_id  integer NOT NULL REFERENCES care_treatments(id) ON DELETE CASCADE,
  sold_on       date NOT NULL,
  payer         text NOT NULL CHECK (payer IN ('patient', 'region')),
  net           bigint NOT NULL CHECK (net > 0),
  vat           bigint NOT NULL DEFAULT 0,
  voucher_id    integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS care_sales_company ON care_sales(company_id, sold_on);
CREATE TABLE IF NOT EXISTS care_vat_years (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year            integer NOT NULL,
  common_vat      bigint NOT NULL,
  share_pct       integer NOT NULL CHECK (share_pct BETWEEN 0 AND 100),
  non_deductible  bigint NOT NULL,
  voucher_id      integer REFERENCES vouchers(id),
  PRIMARY KEY (company_id, year)
);
