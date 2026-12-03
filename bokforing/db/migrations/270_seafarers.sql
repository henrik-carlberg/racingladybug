-- Sjöinkomst och sjöfartsstöd: fartyg, sjömännens perioder ombord och sjöfartsstöd per månad
CREATE TABLE IF NOT EXISTS vessels (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  call_sign       text NOT NULL DEFAULT '',
  flag            text NOT NULL CHECK (flag IN ('SE','EES','other')),
  area            text NOT NULL CHECK (area IN ('near','far')),
  ocean           boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sea_periods (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id     integer NOT NULL REFERENCES employees(id),
  vessel_id       integer NOT NULL REFERENCES vessels(id) ON DELETE CASCADE,
  from_on         date NOT NULL,
  to_on           date NOT NULL CHECK (to_on >= from_on),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sea_periods_emp ON sea_periods(company_id, employee_id);
CREATE TABLE IF NOT EXISTS sea_support (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vessel_id       integer NOT NULL REFERENCES vessels(id) ON DELETE CASCADE,
  period          text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  tax             bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  fees            bigint NOT NULL DEFAULT 0 CHECK (fees >= 0),
  applied_on      date,
  paid_on         date,
  voucher_id      integer REFERENCES vouchers(id),
  PRIMARY KEY (company_id, vessel_id, period)
);
