-- Gym och träningscenter: medlemskort som förskott, intäkt per månad, uppehåll, uppsägning och PT-klippkort
CREATE TABLE IF NOT EXISTS gym_memberships (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member           text NOT NULL,
  months           integer NOT NULL CHECK (months BETWEEN 1 AND 36),
  start_on         date NOT NULL,
  next_due         date NOT NULL,
  end_on           date NOT NULL,
  price            bigint NOT NULL CHECK (price > 0),
  net              bigint NOT NULL CHECK (net > 0),
  vat              bigint NOT NULL CHECK (vat >= 0),
  consumed         integer NOT NULL DEFAULT 0 CHECK (consumed >= 0),
  refunded         integer NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  paused_months    integer NOT NULL DEFAULT 0 CHECK (paused_months BETWEEN 0 AND 6),
  cancelled_on     date,
  voucher_id       integer REFERENCES vouchers(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (consumed + refunded <= months)
);
CREATE INDEX IF NOT EXISTS gym_memberships_company_idx ON gym_memberships (company_id, end_on);
CREATE TABLE IF NOT EXISTS gym_pt_cards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  member      text NOT NULL,
  sessions    integer NOT NULL CHECK (sessions BETWEEN 1 AND 100),
  used        integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  price       bigint NOT NULL CHECK (price > 0),
  net         bigint NOT NULL CHECK (net > 0),
  vat         bigint NOT NULL CHECK (vat >= 0),
  sold_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (used <= sessions)
);
