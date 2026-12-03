-- Arbetsrum i bostaden (enskild näringsidkare): schablonavdrag efter 800 timmar eller skälig del av bostadskostnaden för särskilt inrättat rum
CREATE TABLE IF NOT EXISTS home_offices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year        integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  housing     text NOT NULL CHECK (housing IN ('owned', 'rented')),   -- ägd av dig/make/maka, eller bostadsrätt/hyresrätt
  dedicated   boolean NOT NULL DEFAULT false,                         -- särskilt inrättad del av bostaden
  hours       integer NOT NULL DEFAULT 0 CHECK (hours >= 0 AND hours <= 8784),
  room_area   numeric(6,1),
  total_area  numeric(6,1),
  note        text NOT NULL DEFAULT '',
  voucher_id  integer REFERENCES vouchers(id) ON DELETE SET NULL,   -- skälig del bokförd som lokalkostnad mot egen insättning
  UNIQUE (company_id, year)
);
CREATE TABLE IF NOT EXISTS home_office_costs (
  id          serial PRIMARY KEY,
  office_id   integer NOT NULL REFERENCES home_offices(id) ON DELETE CASCADE,
  description text NOT NULL,
  amount      bigint NOT NULL CHECK (amount > 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);
