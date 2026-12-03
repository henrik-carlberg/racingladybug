-- Ändring av aktiekapital: fondemission, minskning av aktiekapitalet och apportemission
CREATE TABLE IF NOT EXISTS share_capital_changes (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('bonus', 'reduction', 'in_kind')),
  decided_on     date NOT NULL,
  amount         bigint NOT NULL CHECK (amount > 0),          -- ändring av aktiekapitalet
  new_shares     integer NOT NULL DEFAULT 0 CHECK (new_shares >= 0),
  share_class    text NOT NULL DEFAULT 'B' CHECK (share_class IN ('A','B')),
  source_account integer,                                      -- fondemission: 2091 eller 2085; minskning: ändamål som konto
  purpose        text CHECK (purpose IS NULL OR purpose IN ('free_equity', 'repayment', 'loss')),
  -- apportemission
  holder_name    text NOT NULL DEFAULT '',
  holder_id      text NOT NULL DEFAULT '',
  asset_account  integer,
  asset_text     text NOT NULL DEFAULT '',
  asset_value    bigint,
  valuation_note text NOT NULL DEFAULT '',
  -- checklista
  minutes_done   boolean NOT NULL DEFAULT false,
  filed_on       date,
  status         text NOT NULL DEFAULT 'decided' CHECK (status IN ('decided', 'registered', 'cancelled')),
  registered_on  date,
  voucher_id     integer REFERENCES vouchers(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE share_events DROP CONSTRAINT IF EXISTS share_events_kind_check;
ALTER TABLE share_events ADD CONSTRAINT share_events_kind_check CHECK (kind IN ('founding','transfer','issue','contribution','bonus','reduction','in_kind'));
