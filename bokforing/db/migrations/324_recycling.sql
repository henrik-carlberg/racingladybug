-- Återvinning och skrot: vågsedlar per inköp (företag med omvänd moms, privatpersoner utan moms), kontantförbud, försäljning med omvänd moms och marginal per sort
CREATE TABLE IF NOT EXISTS rc_grades (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS rc_purchases (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  grade_id     integer NOT NULL REFERENCES rc_grades(id) ON DELETE CASCADE,
  seller       text NOT NULL,
  seller_kind  text NOT NULL CHECK (seller_kind IN ('company','private')),
  id_number    text,
  kg           numeric(12,2) NOT NULL CHECK (kg > 0),
  price_per_kg bigint NOT NULL CHECK (price_per_kg > 0),
  net          bigint NOT NULL,
  vat          bigint NOT NULL DEFAULT 0,
  payment      text NOT NULL CHECK (payment IN ('bank','swish')),
  day          date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS rc_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  grade_id    integer NOT NULL REFERENCES rc_grades(id) ON DELETE CASCADE,
  buyer       text NOT NULL,
  buyer_orgnr text NOT NULL,
  kg          numeric(12,2) NOT NULL CHECK (kg > 0),
  net         bigint NOT NULL CHECK (net > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
