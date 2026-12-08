-- Biluthyrning: bilar med dygns- och kilometerpris, hyror med deposition, skada med självrisk och fordran på försäkringsbolaget
CREATE TABLE IF NOT EXISTS rn_cars (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno        text NOT NULL,
  model        text NOT NULL,
  day_rate     bigint NOT NULL CHECK (day_rate > 0),
  km_rate      bigint NOT NULL DEFAULT 0,
  free_km      integer NOT NULL DEFAULT 0,
  active       boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, regno)
);
CREATE TABLE IF NOT EXISTS rn_rentals (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  car_id           integer NOT NULL REFERENCES rn_cars(id) ON DELETE CASCADE,
  customer         text NOT NULL,
  starts_on        date NOT NULL,
  ends_on          date NOT NULL CHECK (ends_on >= starts_on),
  deposit          bigint NOT NULL DEFAULT 0,
  returned_on      date,
  km               integer,
  rental_net       bigint NOT NULL DEFAULT 0,
  fuel_net         bigint NOT NULL DEFAULT 0,
  damage           bigint NOT NULL DEFAULT 0,
  insurer          text,
  insurer_due      bigint NOT NULL DEFAULT 0,
  insurer_paid_on  date,
  voucher_id       integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS rn_rentals_car ON rn_rentals (car_id, starts_on);
