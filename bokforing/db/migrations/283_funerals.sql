-- Begravningsbyrå: uppdrag per dödsbo, förskott, utlägg som vidarefaktureras utan moms och egna tjänster med moms
CREATE TABLE IF NOT EXISTS funerals (
  id                serial PRIMARY KEY,
  company_id        integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  estate            text NOT NULL,
  contact           text,
  opened_on         date NOT NULL,
  advance           bigint NOT NULL DEFAULT 0,
  closed_on         date,
  final_voucher_id  integer REFERENCES vouchers(id),
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS funeral_items (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  funeral_id   integer NOT NULL REFERENCES funerals(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('service', 'outlay')),
  description  text NOT NULL,
  amount       bigint NOT NULL CHECK (amount > 0),
  added_on     date NOT NULL,
  voucher_id   integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS funeral_advances (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  funeral_id  integer NOT NULL REFERENCES funerals(id) ON DELETE CASCADE,
  amount      bigint NOT NULL CHECK (amount > 0),
  paid_on     date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
