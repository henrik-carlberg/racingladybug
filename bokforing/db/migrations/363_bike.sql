-- Cykelverkstad och uthyrning: dagskassa med reparationer 6 % och försäljning 25 %, hyrcyklar med avskrivning, uthyrning med deposition
CREATE TABLE IF NOT EXISTS cy_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  repair      bigint NOT NULL DEFAULT 0 CHECK (repair >= 0),
  sales       bigint NOT NULL DEFAULT 0 CHECK (sales >= 0),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS cy_bikes (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name         text NOT NULL,
  cost         bigint NOT NULL CHECK (cost > 0),
  acquired_on  date NOT NULL,
  depreciated  bigint NOT NULL DEFAULT 0 CHECK (depreciated >= 0 AND depreciated <= cost),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS cy_rentals (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  bike_id      integer NOT NULL REFERENCES cy_bikes(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  from_day     date NOT NULL,
  days         integer NOT NULL CHECK (days BETWEEN 1 AND 60),
  gross        bigint NOT NULL CHECK (gross >= 0),
  deposit      bigint NOT NULL CHECK (deposit >= 0),
  returned_on  date,
  kept         bigint NOT NULL DEFAULT 0 CHECK (kept >= 0 AND kept <= deposit)
);
CREATE UNIQUE INDEX IF NOT EXISTS cy_rentals_out ON cy_rentals (bike_id) WHERE returned_on IS NULL;
