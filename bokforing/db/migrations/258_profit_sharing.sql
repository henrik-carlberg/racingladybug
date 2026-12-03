-- Vinstandelsstiftelse: villkor, årlig avsättning med särskild löneskatt och fördelning per anställd
CREATE TABLE IF NOT EXISTS profit_foundation_plans (
  company_id       integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  foundation_name  text NOT NULL,
  foundation_orgnr text NOT NULL DEFAULT '',
  percent          numeric(5,2) NOT NULL CHECK (percent > 0 AND percent <= 100),   -- andel av resultatet före avsättning
  threshold        bigint NOT NULL DEFAULT 0 CHECK (threshold >= 0),              -- resultat som måste uppnås först
  max_per_employee bigint CHECK (max_per_employee > 0),
  distribution     text NOT NULL DEFAULT 'equal' CHECK (distribution IN ('equal', 'hours')),
  conditions       text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS profit_foundation_allocations (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year           integer NOT NULL,
  profit         bigint NOT NULL,
  amount         bigint NOT NULL CHECK (amount > 0),
  payroll_tax    bigint NOT NULL,
  shares         jsonb NOT NULL DEFAULT '[]',
  voucher_id     integer REFERENCES vouchers(id) ON DELETE SET NULL,
  paid_on        date,
  paid_voucher_id integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, year)
);
