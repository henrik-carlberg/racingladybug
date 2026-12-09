-- Musiker och artist: turnéer med budget, gage med agentprovision, upphovsrättsersättningar, merchandise och turnékostnader
CREATE TABLE IF NOT EXISTS mu_tours (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  budget      bigint NOT NULL DEFAULT 0 CHECK (budget >= 0),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS mu_gigs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tour_id     integer REFERENCES mu_tours(id) ON DELETE SET NULL,
  venue       text NOT NULL,
  day         date NOT NULL,
  fee         bigint NOT NULL CHECK (fee > 0),
  agent_pct   integer NOT NULL DEFAULT 0 CHECK (agent_pct BETWEEN 0 AND 500),
  commission  bigint NOT NULL DEFAULT 0,
  gross       bigint NOT NULL,
  paid_on     date,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS mu_royalties (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  society     text NOT NULL,
  period      text NOT NULL,
  net         bigint NOT NULL CHECK (net > 0),
  rate        integer NOT NULL CHECK (rate IN (0, 6)),
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (company_id, society, period)
);
CREATE TABLE IF NOT EXISTS mu_merch (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('purchase','sale')),
  units       integer NOT NULL,
  value       bigint NOT NULL,
  amount      bigint NOT NULL DEFAULT 0,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS mu_costs (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  tour_id     integer NOT NULL REFERENCES mu_tours(id) ON DELETE CASCADE,
  what        text NOT NULL,
  net         bigint NOT NULL,
  day         date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
