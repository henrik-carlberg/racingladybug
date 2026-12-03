-- Ersättning till idrottsutövare i ideell förening (gräns ett halvt prisbasbelopp per år)
CREATE TABLE IF NOT EXISTS athletes (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  pnr             text NOT NULL DEFAULT '',
  sport           text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS athlete_payments (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  athlete_id      integer NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  paid_on         date NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('fee','travel','equipment')),
  amount          bigint NOT NULL CHECK (amount > 0),
  tax             bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  note            text NOT NULL DEFAULT '',
  voucher_id      integer REFERENCES vouchers(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS athlete_payments_a ON athlete_payments(athlete_id, paid_on);
CREATE TABLE IF NOT EXISTS athlete_fee_bookings (
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  athlete_id      integer NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  year            integer NOT NULL,
  base            bigint NOT NULL,
  fee             bigint NOT NULL,
  voucher_id      integer REFERENCES vouchers(id),
  PRIMARY KEY (company_id, athlete_id, year)
);
