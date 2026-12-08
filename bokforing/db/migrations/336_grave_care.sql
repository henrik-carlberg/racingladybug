-- Gravskötsel: förskottsbetalda skötselavtal (förutbetald intäkt som förs över linjärt per avtalsmånad) och säsongsplanteringar, 25 % moms
CREATE TABLE IF NOT EXISTS gc_contracts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  holder      text NOT NULL,
  grave       text NOT NULL,
  years       integer NOT NULL CHECK (years BETWEEN 1 AND 25),
  starts_on   date NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS gc_recognitions (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  integer NOT NULL REFERENCES gc_contracts(id) ON DELETE CASCADE,
  month_from   integer NOT NULL,
  month_to     integer NOT NULL CHECK (month_to >= month_from),
  amount       bigint NOT NULL,
  day          date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id),
  UNIQUE (contract_id, month_to)
);
CREATE TABLE IF NOT EXISTS gc_plantings (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contract_id  integer REFERENCES gc_contracts(id) ON DELETE SET NULL,
  customer     text NOT NULL,
  season       text NOT NULL,
  gross        bigint NOT NULL CHECK (gross > 0),
  day          date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id)
);
