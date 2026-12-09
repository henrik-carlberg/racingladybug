-- Kennel och hunduppfödning: avelsdjur med avskrivning, kullar med kostnader, handpenning och valpförsäljning
CREATE TABLE IF NOT EXISTS kn_dogs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  acquired_on date NOT NULL,
  cost        bigint NOT NULL CHECK (cost > 0),
  depreciated bigint NOT NULL DEFAULT 0 CHECK (depreciated >= 0),
  retired_on  date,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS kn_litters (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  mother      text NOT NULL DEFAULT '',
  born_on     date NOT NULL,
  puppies     integer NOT NULL CHECK (puppies BETWEEN 1 AND 20),
  cost        bigint NOT NULL DEFAULT 0,
  sold        integer NOT NULL DEFAULT 0 CHECK (sold >= 0 AND sold <= puppies),
  cogs        bigint NOT NULL DEFAULT 0,
  revenue     bigint NOT NULL DEFAULT 0,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS kn_deposits (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  litter_id   integer NOT NULL REFERENCES kn_litters(id) ON DELETE CASCADE,
  buyer       text NOT NULL,
  gross       bigint NOT NULL CHECK (gross > 0),
  net         bigint NOT NULL,
  day         date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','used','refunded')),
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS kn_sales (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  litter_id   integer NOT NULL REFERENCES kn_litters(id) ON DELETE CASCADE,
  buyer       text NOT NULL,
  price       bigint NOT NULL CHECK (price > 0),
  deposit_id  integer REFERENCES kn_deposits(id),
  cogs        bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
