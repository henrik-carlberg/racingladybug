-- Hemtjänst enligt LOV: beviljad och utförd tid per brukare, kommunens ersättning och privata tilläggstjänster
CREATE TABLE IF NOT EXISTS home_care_clients (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code           text NOT NULL,
  municipality   text NOT NULL,
  granted_hours  numeric(7,2) NOT NULL CHECK (granted_hours >= 0),
  hourly_rate    bigint NOT NULL CHECK (hourly_rate > 0),
  start_on       date NOT NULL,
  end_on         date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS home_care_months (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  client_id        integer NOT NULL REFERENCES home_care_clients(id) ON DELETE CASCADE,
  period           text NOT NULL,
  performed_hours  numeric(7,2) NOT NULL CHECK (performed_hours >= 0),
  paid_hours       numeric(7,2) NOT NULL CHECK (paid_hours >= 0),
  amount           bigint NOT NULL CHECK (amount >= 0),
  voucher_id       integer REFERENCES vouchers(id),
  UNIQUE (client_id, period)
);
CREATE TABLE IF NOT EXISTS home_care_extras (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  client_id    integer NOT NULL REFERENCES home_care_clients(id) ON DELETE CASCADE,
  done_on      date NOT NULL,
  description  text NOT NULL,
  amount       bigint NOT NULL CHECK (amount > 0),
  vat          bigint NOT NULL CHECK (vat >= 0),
  rut          bigint NOT NULL DEFAULT 0 CHECK (rut >= 0),
  voucher_id   integer REFERENCES vouchers(id)
);
