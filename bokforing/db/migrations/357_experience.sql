-- Escape room och upplevelser: rum, förbetalda bokningar per pass, avbokning med avgift, presentkort och företagspaket
CREATE TABLE IF NOT EXISTS ex_rooms (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name           text NOT NULL,
  slots_per_week integer NOT NULL CHECK (slots_per_week BETWEEN 1 AND 500),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS ex_vouchers (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code        text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  left_gross  bigint NOT NULL CHECK (left_gross >= 0),
  net_left    bigint NOT NULL CHECK (net_left >= 0),
  sold_on     date NOT NULL,
  expired_on  date,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS ex_bookings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  room_id     integer NOT NULL REFERENCES ex_rooms(id) ON DELETE CASCADE,
  day         date NOT NULL,
  slot        text NOT NULL,
  customer    text NOT NULL,
  players     integer NOT NULL CHECK (players BETWEEN 1 AND 50),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  voucher     integer REFERENCES ex_vouchers(id),
  status      text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','played','cancelled')),
  refund      bigint,
  paid_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ex_bookings_slot ON ex_bookings (room_id, day, slot) WHERE status <> 'cancelled';
CREATE TABLE IF NOT EXISTS ex_packages (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  day         date NOT NULL,
  activity    bigint NOT NULL DEFAULT 0,
  food        bigint NOT NULL DEFAULT 0,
  voucher_id  integer REFERENCES vouchers(id)
);
