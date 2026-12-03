-- Arrende och jakträtt: avtal med årlig avgift, indexuppräkning, årsbokningar och periodisering av förskott
CREATE TABLE IF NOT EXISTS land_leases (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  direction     text NOT NULL CHECK (direction IN ('out', 'in')),
  kind          text NOT NULL CHECK (kind IN ('farm', 'hunting', 'other')),
  counterparty  text NOT NULL,
  description   text NOT NULL DEFAULT '',
  annual_fee    bigint NOT NULL CHECK (annual_fee > 0),
  index_base    numeric(8,2),
  start_on      date NOT NULL,
  end_on        date NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (end_on >= start_on)
);
CREATE TABLE IF NOT EXISTS lease_years (
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  lease_id      integer NOT NULL REFERENCES land_leases(id) ON DELETE CASCADE,
  year          integer NOT NULL,
  net           bigint NOT NULL,
  vat           bigint NOT NULL,
  index_value   numeric(8,2),
  paid_on       date NOT NULL,
  prepaid       boolean NOT NULL DEFAULT false,
  voucher_id    integer REFERENCES vouchers(id),
  periodized_voucher_id integer REFERENCES vouchers(id),
  PRIMARY KEY (lease_id, year)
);
