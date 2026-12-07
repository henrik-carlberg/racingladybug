-- Tatueringsstudio: bokningar med handpenning (momsas vid betalning), sessioner, eftervårdsprodukter och gästartister som hyr stol
CREATE TABLE IF NOT EXISTS tt_bookings (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer        text NOT NULL,
  artist          text NOT NULL DEFAULT '',
  session_on      date NOT NULL,
  deposit         bigint NOT NULL CHECK (deposit >= 0),
  deposit_paid_on date,
  status          text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','done','noshow')),
  price           bigint,
  closed_on       date,
  voucher_id      integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS tt_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  description text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS tt_guests (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  orgnr           text NOT NULL DEFAULT '',
  monthly_rent    bigint NOT NULL CHECK (monthly_rent > 0),
  start_on        date NOT NULL,
  end_on          date,
  fixed_hours     boolean NOT NULL DEFAULT false,
  salon_prices    boolean NOT NULL DEFAULT false,
  salon_checkout  boolean NOT NULL DEFAULT false,
  salon_bookings  boolean NOT NULL DEFAULT false,
  salon_tools     boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS tt_guest_charges (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  guest_id    integer NOT NULL REFERENCES tt_guests(id) ON DELETE CASCADE,
  period      text NOT NULL,
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (guest_id, period)
);
