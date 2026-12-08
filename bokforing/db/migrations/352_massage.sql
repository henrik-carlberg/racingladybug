-- Massage och friskvård: behandlingar direkt eller via friskvårdsportal, klippkort som intäktsförs per klipp och portalavräkningar
CREATE TABLE IF NOT EXISTS ms_treatments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  treatment   text NOT NULL,
  portal      text,
  gross       bigint NOT NULL CHECK (gross > 0),
  card_id     integer,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS ms_treatments_company ON ms_treatments (company_id, day);
CREATE TABLE IF NOT EXISTS ms_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  treatment   text NOT NULL,
  portal      text,
  clips       integer NOT NULL CHECK (clips > 0 AND clips <= 100),
  used        integer NOT NULL DEFAULT 0,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  sold_on     date NOT NULL,
  expired_on  date,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS ms_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  portal      text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  fee         bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
