-- Spelstudio: aktiverade utvecklingsutgifter (bara K3) med fond för utvecklingsutgifter, avskrivning efter release och plattformsutbetalningar i valuta
CREATE TABLE IF NOT EXISTS gs_games (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       text NOT NULL,
  life_months integer NOT NULL CHECK (life_months BETWEEN 1 AND 120),
  released_on date,
  UNIQUE (company_id, title)
);
CREATE TABLE IF NOT EXISTS gs_capitalizations (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  game_id     integer NOT NULL REFERENCES gs_games(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  ab          boolean NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS gs_amortizations (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  game_id     integer NOT NULL REFERENCES gs_games(id) ON DELETE CASCADE,
  month       text NOT NULL,
  amount      bigint NOT NULL,
  ab          boolean NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (game_id, month)
);
CREATE TABLE IF NOT EXISTS gs_payouts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  game_id     integer REFERENCES gs_games(id) ON DELETE SET NULL,
  platform    text NOT NULL,
  day         date NOT NULL,
  currency    text NOT NULL,
  foreign_amount bigint NOT NULL CHECK (foreign_amount > 0),
  rate        numeric(12,4) NOT NULL,
  sek         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
