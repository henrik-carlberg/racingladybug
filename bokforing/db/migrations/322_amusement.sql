-- Nöjespark och lekland: entré 6 %, mat 12 %, varor 25 % per dag, kalaspaket och årskort som intäktsförs över tolv månader
CREATE TABLE IF NOT EXISTS fun_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  admission   bigint NOT NULL DEFAULT 0,
  food        bigint NOT NULL DEFAULT 0,
  merch       bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS fun_parties (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  day         date NOT NULL,
  kids        integer NOT NULL CHECK (kids > 0),
  gross       bigint NOT NULL,
  admission   bigint NOT NULL,
  food        bigint NOT NULL,
  merch       bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fun_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  holder      text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fun_card_recognitions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  card_id     integer NOT NULL REFERENCES fun_cards(id) ON DELETE CASCADE,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (card_id, month)
);
