-- Coworking: medlemskap och mötesrum 25 %, momsfria kontorsrum eller frivillig skattskyldighet per hyresgäst, avdrag för gemensamma kostnader efter omsättning
CREATE TABLE IF NOT EXISTS cw_members (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  orgnr       text,
  kind        text NOT NULL CHECK (kind IN ('desk','office')),
  voluntary   boolean NOT NULL DEFAULT false,
  monthly     bigint NOT NULL CHECK (monthly > 0),
  started_on  date NOT NULL,
  ended_on    date,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS cw_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member_id   integer NOT NULL REFERENCES cw_members(id) ON DELETE CASCADE,
  month       text NOT NULL,
  account     integer NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (member_id, month)
);
CREATE TABLE IF NOT EXISTS cw_meetings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  day         date NOT NULL,
  hours       numeric(5,2) NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS cw_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  description text NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  deductible  bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
