-- Parkeringsbolag: områden, P-intäkter per dag, månadskort som periodiseras, kontrollavgifter utan moms och markhyra i procent
CREATE TABLE IF NOT EXISTS parking_areas (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  landowner   text NOT NULL DEFAULT '',
  rent_pct    numeric(5,2) NOT NULL DEFAULT 0 CHECK (rent_pct >= 0 AND rent_pct <= 100),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS parking_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  area_id     integer NOT NULL REFERENCES parking_areas(id) ON DELETE CASCADE,
  day         date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (area_id, day)
);
CREATE TABLE IF NOT EXISTS parking_permits (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  area_id     integer NOT NULL REFERENCES parking_areas(id) ON DELETE CASCADE,
  holder      text NOT NULL,
  months      integer NOT NULL CHECK (months BETWEEN 1 AND 24),
  start_on    date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  recognized  bigint NOT NULL DEFAULT 0 CHECK (recognized >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (recognized <= net)
);
CREATE TABLE IF NOT EXISTS parking_fines (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  area_id         integer NOT NULL REFERENCES parking_areas(id) ON DELETE CASCADE,
  reg             text NOT NULL,
  issued_on       date NOT NULL,
  amount          bigint NOT NULL CHECK (amount > 0),
  paid_on         date,
  written_off_on  date,
  voucher_id      integer REFERENCES vouchers(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (paid_on IS NULL OR written_off_on IS NULL)
);
CREATE TABLE IF NOT EXISTS parking_rents (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  area_id     integer NOT NULL REFERENCES parking_areas(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  base        bigint NOT NULL,
  rent        bigint NOT NULL CHECK (rent >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (area_id, period)
);
