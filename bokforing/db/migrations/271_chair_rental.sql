-- Hyrstol: stolhyresgäster i salong, månadsdebitering och kontroll mot dold anställning
CREATE TABLE IF NOT EXISTS chair_tenants (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  orgnr           text NOT NULL,
  monthly_rent    bigint NOT NULL CHECK (monthly_rent > 0),
  start_on        date NOT NULL,
  end_on          date,
  f_tax           boolean NOT NULL DEFAULT false,
  f_tax_checked_on date,
  fixed_hours     boolean NOT NULL DEFAULT false,
  salon_prices    boolean NOT NULL DEFAULT false,
  salon_checkout  boolean NOT NULL DEFAULT false,
  salon_bookings  boolean NOT NULL DEFAULT false,
  salon_tools     boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chair_charges (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tenant_id       integer NOT NULL REFERENCES chair_tenants(id) ON DELETE CASCADE,
  period          text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net             bigint NOT NULL,
  vat             bigint NOT NULL,
  due_on          date NOT NULL,
  voucher_id      integer REFERENCES vouchers(id),
  paid_on         date,
  payment_voucher_id integer REFERENCES vouchers(id),
  UNIQUE (tenant_id, period)
);
