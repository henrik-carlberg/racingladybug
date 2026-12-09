-- Padelhall: banor och bokningar, dagskassa, medlemskap som intäktsförs per månad och klippkort
CREATE TABLE IF NOT EXISTS pd_courts (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  hours_per_week  integer NOT NULL CHECK (hours_per_week BETWEEN 1 AND 168),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS pd_bookings (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  court_id    integer NOT NULL REFERENCES pd_courts(id) ON DELETE CASCADE,
  day         date NOT NULL,
  slot        text NOT NULL,
  player      text NOT NULL,
  gross       bigint NOT NULL CHECK (gross >= 0),
  card_id     integer,
  UNIQUE (court_id, day, slot)
);
CREATE INDEX IF NOT EXISTS pd_bookings_company ON pd_bookings (company_id, day);
CREATE TABLE IF NOT EXISTS pd_days (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day         date NOT NULL,
  course      bigint NOT NULL DEFAULT 0 CHECK (course >= 0),
  shop        bigint NOT NULL DEFAULT 0 CHECK (shop >= 0),
  cafe        bigint NOT NULL DEFAULT 0 CHECK (cafe >= 0),
  UNIQUE (company_id, day)
);
CREATE TABLE IF NOT EXISTS pd_members (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member      text NOT NULL,
  start_month text NOT NULL,
  months      integer NOT NULL CHECK (months BETWEEN 1 AND 24),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0 CHECK (recognized >= 0 AND recognized <= net)
);
CREATE TABLE IF NOT EXISTS pd_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member      text NOT NULL,
  clips       integer NOT NULL CHECK (clips BETWEEN 2 AND 100),
  used        integer NOT NULL DEFAULT 0 CHECK (used >= 0 AND used <= clips),
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  recognized  bigint NOT NULL DEFAULT 0,
  sold_on     date NOT NULL
);
