-- Biograf och teater: föreställningar med biljetter (6 %) och kiosk (12/25 %), filmhyra med procent och minimigaranti per vecka
CREATE TABLE IF NOT EXISTS cinema_films (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title          text NOT NULL,
  distributor    text NOT NULL,
  rental_pct     numeric(5,2) NOT NULL CHECK (rental_pct >= 0 AND rental_pct <= 100),
  min_guarantee  bigint NOT NULL DEFAULT 0 CHECK (min_guarantee >= 0),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cinema_screenings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  film_id     integer NOT NULL REFERENCES cinema_films(id) ON DELETE CASCADE,
  day         date NOT NULL,
  tickets     integer NOT NULL CHECK (tickets >= 0),
  ticket_gross bigint NOT NULL CHECK (ticket_gross >= 0),
  ticket_net  bigint NOT NULL CHECK (ticket_net >= 0),
  kiosk12     bigint NOT NULL DEFAULT 0 CHECK (kiosk12 >= 0),
  kiosk25     bigint NOT NULL DEFAULT 0 CHECK (kiosk25 >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cinema_screenings_film_idx ON cinema_screenings (film_id, day);
CREATE TABLE IF NOT EXISTS cinema_settlements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  film_id     integer NOT NULL REFERENCES cinema_films(id) ON DELETE CASCADE,
  week_start  date NOT NULL,
  ticket_net  bigint NOT NULL,
  rental      bigint NOT NULL CHECK (rental >= 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (film_id, week_start)
);
