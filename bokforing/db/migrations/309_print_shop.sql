-- Tryckeri: tryckjobb från offert till leverans, papper ur lager till pågående arbete, makulatur och moms 6/25 %
CREATE TABLE IF NOT EXISTS print_jobs (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer      text NOT NULL,
  title         text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('print', 'books')),
  quote         bigint NOT NULL CHECK (quote > 0),
  quoted_on     date NOT NULL,
  confirmed_on  date,
  printed_on    date,
  paper_cost    bigint NOT NULL DEFAULT 0 CHECK (paper_cost >= 0),
  spoilage      bigint NOT NULL DEFAULT 0 CHECK (spoilage >= 0),
  delivered_on  date,
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
