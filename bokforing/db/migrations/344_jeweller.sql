-- Guldsmed och urmakare: reparationer med förskott, inköp från privatpersoner mot legitimation och försäljning
CREATE TABLE IF NOT EXISTS jw_repairs (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  item         text NOT NULL,
  received_on  date NOT NULL,
  deposit      bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  price        bigint CHECK (price > 0),
  ready_on     date,
  collected_on date,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS jw_repairs_company ON jw_repairs (company_id, collected_on);
CREATE TABLE IF NOT EXISTS jw_purchases (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('resale','melt','investment')),
  seller      text NOT NULL,
  pnr         text NOT NULL,
  id_doc      text NOT NULL,
  item        text NOT NULL,
  grams       numeric(10,2) NOT NULL CHECK (grams > 0),
  fineness    integer NOT NULL CHECK (fineness > 0 AND fineness <= 1000),
  price       bigint NOT NULL CHECK (price > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS jw_purchases_company ON jw_purchases (company_id, day);
CREATE TABLE IF NOT EXISTS jw_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('new','used','investment','refinery')),
  buyer       text NOT NULL,
  vat_no      text,
  item        text NOT NULL,
  fine_grams  numeric(10,3),
  amount      bigint NOT NULL CHECK (amount > 0),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
