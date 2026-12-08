-- Gårdsmejeri: mjölkinköp 12 %, ystade batcher i lager tills de är mogna och godkända, försäljning 12 % med lagervärde till kostnad
CREATE TABLE IF NOT EXISTS fd_milk (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  supplier    text NOT NULL,
  litres      numeric(12,1) NOT NULL CHECK (litres > 0),
  net         bigint NOT NULL CHECK (net > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fd_batches (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  cheese       text NOT NULL,
  made_on      date NOT NULL,
  ripen_days   integer NOT NULL CHECK (ripen_days BETWEEN 0 AND 1500),
  kg           numeric(12,2) NOT NULL CHECK (kg > 0),
  cost         bigint NOT NULL CHECK (cost > 0),
  status       text NOT NULL DEFAULT 'ripening' CHECK (status IN ('ripening','approved','rejected')),
  decided_on   date,
  written_off  bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fd_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    integer NOT NULL REFERENCES fd_batches(id) ON DELETE CASCADE,
  buyer       text NOT NULL,
  kg          numeric(12,2) NOT NULL CHECK (kg > 0),
  net         bigint NOT NULL CHECK (net > 0),
  cogs        bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
