-- Pantbank: belåning, ränta per påbörjad månad, inlösen, förlängning, auktion och överskott till pantsättaren
CREATE TABLE IF NOT EXISTS pawn_loans (
  id                 serial PRIMARY KEY,
  company_id         integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  number             text NOT NULL,
  item               text NOT NULL,
  valuation          bigint NOT NULL CHECK (valuation > 0),
  principal          bigint NOT NULL CHECK (principal > 0),
  monthly_rate       numeric(5,2) NOT NULL CHECK (monthly_rate >= 0 AND monthly_rate <= 10),
  lent_on            date NOT NULL,
  interest_from      date NOT NULL,
  due_on             date NOT NULL,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'redeemed', 'auctioned')),
  closed_on          date,
  sale_price         bigint CHECK (sale_price >= 0),
  surplus            bigint CHECK (surplus >= 0),
  loss               bigint CHECK (loss >= 0),
  surplus_settled_on date,
  surplus_settlement text CHECK (surplus_settlement IN ('paid', 'forfeited')),
  voucher_id         integer REFERENCES vouchers(id),
  close_voucher_id   integer REFERENCES vouchers(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
