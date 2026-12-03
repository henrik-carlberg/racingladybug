-- Vinstmarginalbeskattning av resetjänster: marginalen per resa (pris minus köpta resetjänster, inkl. moms)
CREATE TABLE IF NOT EXISTS travel_packages (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            text NOT NULL,
  customer        text NOT NULL DEFAULT '',
  departs_on      date NOT NULL,
  returns_on      date NOT NULL,
  price           bigint NOT NULL CHECK (price >= 0),
  voucher_id      integer REFERENCES vouchers(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS travel_costs (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  package_id      integer NOT NULL REFERENCES travel_packages(id) ON DELETE CASCADE,
  supplier        text NOT NULL,
  description     text NOT NULL DEFAULT '',
  amount          bigint NOT NULL CHECK (amount > 0),
  outside_eu      boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS travel_costs_package ON travel_costs(package_id);
