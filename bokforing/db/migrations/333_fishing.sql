-- Yrkesfiske: landningar per art, avräkningsnota från förstahandsköpare med 12 % moms, kvot, licens och bränsle
CREATE TABLE IF NOT EXISTS fi_landings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  species     text NOT NULL,
  kg          numeric(12,2) NOT NULL CHECK (kg > 0),
  day         date NOT NULL,
  buyer       text NOT NULL,
  note_no     text,
  note_on     date,
  net         bigint,
  vat         bigint,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS fi_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('quota','licence','fuel')),
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
