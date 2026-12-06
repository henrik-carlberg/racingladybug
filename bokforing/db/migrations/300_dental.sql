-- Tandvård: momsfria behandlingar med statligt tandvårdsstöd från Försäkringskassan och frisktandvård som förskott
CREATE TABLE IF NOT EXISTS dental_treatments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  patient     text NOT NULL,
  treated_on  date NOT NULL,
  fee         bigint NOT NULL CHECK (fee > 0),
  subsidy     bigint NOT NULL DEFAULT 0 CHECK (subsidy >= 0 AND subsidy <= fee),
  voucher_id  integer REFERENCES vouchers(id),
  fk_paid_on  date,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dental_treatments_open ON dental_treatments (company_id) WHERE subsidy > 0 AND fk_paid_on IS NULL;
CREATE TABLE IF NOT EXISTS dental_subs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  patient     text NOT NULL,
  total       bigint NOT NULL CHECK (total > 0),
  months      integer NOT NULL CHECK (months BETWEEN 1 AND 60),
  start_on    date NOT NULL,
  recognized  integer NOT NULL DEFAULT 0 CHECK (recognized >= 0 AND recognized <= months),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
