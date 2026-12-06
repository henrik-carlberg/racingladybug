-- Hundpensionat och djurdagis: djur med vaccinationsintyg, pension per natt, klippkort och månadsabonnemang
CREATE TABLE IF NOT EXISTS boarding_pets (
  id                serial PRIMARY KEY,
  company_id        integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  owner             text NOT NULL,
  name              text NOT NULL,
  vaccinated_until  date,
  monthly           bigint CHECK (monthly IS NULL OR monthly > 0),
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS boarding_stays (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  pet_id         integer NOT NULL REFERENCES boarding_pets(id) ON DELETE CASCADE,
  arrive         date NOT NULL,
  depart         date NOT NULL,
  nightly        bigint NOT NULL CHECK (nightly > 0),
  checked_in_on  date,
  checked_out_on date,
  cancelled_on   date,
  voucher_id     integer REFERENCES vouchers(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (depart > arrive)
);
CREATE TABLE IF NOT EXISTS boarding_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  pet_id      integer NOT NULL REFERENCES boarding_pets(id) ON DELETE CASCADE,
  days        integer NOT NULL CHECK (days BETWEEN 1 AND 100),
  used        integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  CHECK (used <= days)
);
CREATE TABLE IF NOT EXISTS boarding_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  pet_id      integer NOT NULL REFERENCES boarding_pets(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (pet_id, period)
);
