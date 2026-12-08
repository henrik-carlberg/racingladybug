-- Bowlinghall: banhyra 6 %, mat 12 %, skohyra och varor 25 %, kalaspaket och seriespel som intäktsförs per månad
CREATE TABLE IF NOT EXISTS bw_visits (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('lanes','party')),
  customer    text NOT NULL,
  day         date NOT NULL,
  lanes       bigint NOT NULL DEFAULT 0,
  food        bigint NOT NULL DEFAULT 0,
  shop        bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS bw_visits_company ON bw_visits (company_id, day);
CREATE TABLE IF NOT EXISTS bw_leagues (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL CHECK (ends_on >= starts_on),
  fee         bigint NOT NULL CHECK (fee > 0),
  teams       integer NOT NULL CHECK (teams > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  through     text,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, name)
);
