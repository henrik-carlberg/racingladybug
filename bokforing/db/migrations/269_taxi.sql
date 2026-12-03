-- Taxi: bilar med taxameter och redovisningscentral, körpass, avstämning och förarprovision
CREATE TABLE IF NOT EXISTS taxi_vehicles (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno           text NOT NULL,
  taxameter_id    text NOT NULL,
  central         text NOT NULL,
  commission_pct  numeric(5,2) NOT NULL DEFAULT 37 CHECK (commission_pct BETWEEN 0 AND 100),
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, regno)
);
CREATE TABLE IF NOT EXISTS taxi_shifts (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id      integer NOT NULL REFERENCES taxi_vehicles(id) ON DELETE CASCADE,
  employee_id     integer REFERENCES employees(id),
  pass_no         integer NOT NULL CHECK (pass_no > 0),
  driven_on       date NOT NULL,
  cash            bigint NOT NULL DEFAULT 0 CHECK (cash >= 0),
  card            bigint NOT NULL DEFAULT 0 CHECK (card >= 0),
  invoiced        bigint NOT NULL DEFAULT 0 CHECK (invoiced >= 0),
  km              integer NOT NULL DEFAULT 0 CHECK (km >= 0),
  voucher_id      integer REFERENCES vouchers(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_id, pass_no)
);
CREATE INDEX IF NOT EXISTS taxi_shifts_company ON taxi_shifts(company_id, driven_on);
CREATE TABLE IF NOT EXISTS taxi_central_reports (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vehicle_id      integer NOT NULL REFERENCES taxi_vehicles(id) ON DELETE CASCADE,
  period          text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  reported_total  bigint NOT NULL CHECK (reported_total >= 0),
  PRIMARY KEY (company_id, vehicle_id, period)
);
ALTER TABLE pay_extra_payouts DROP CONSTRAINT IF EXISTS pay_extra_payouts_kind_check;
ALTER TABLE pay_extra_payouts ADD CONSTRAINT pay_extra_payouts_kind_check
  CHECK (kind IN ('parental', 'wellness', 'gift', 'meal', 'housing', 'staffbuy', 'health', 'parking', 'charging', 'taxi'));
