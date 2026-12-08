-- Tandtekniskt laboratorium: beställningar från kliniker (momsfria), leverans med garantiavsättning, månadsfaktura per klinik
-- och omgörningar inom två års garanti. Patienten anges bara med klinikens referens – inga personnummer.
CREATE TABLE IF NOT EXISTS dl_statements (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  clinic      text NOT NULL,
  month       text NOT NULL,
  total       bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE INDEX IF NOT EXISTS dl_statements_company ON dl_statements (company_id, month);
CREATE TABLE IF NOT EXISTS dl_orders (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  clinic        text NOT NULL,
  ref           text NOT NULL,
  work          text NOT NULL,
  price         bigint NOT NULL CHECK (price >= 0),
  alloy         bigint NOT NULL DEFAULT 0,
  promised_on   date NOT NULL,
  delivered_on  date,
  provision     bigint NOT NULL DEFAULT 0,
  used          bigint NOT NULL DEFAULT 0,
  released      bigint NOT NULL DEFAULT 0,
  remake_of     integer REFERENCES dl_orders(id),
  statement_id  integer REFERENCES dl_statements(id),
  CHECK (used + released <= provision)
);
