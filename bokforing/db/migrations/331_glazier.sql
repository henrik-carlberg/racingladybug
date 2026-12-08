-- Glasmästeri: glasbyte 25 %, försäkringsärenden med självrisk hos kunden och resten som fordran på försäkringsbolaget, ROT för privatpersoner
CREATE TABLE IF NOT EXISTS gl_jobs (
  id              serial PRIMARY KEY,
  company_id      integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer        text NOT NULL,
  pnr             text,
  insurer         text,
  deductible      bigint NOT NULL DEFAULT 0,
  labour          bigint NOT NULL CHECK (labour >= 0),
  material        bigint NOT NULL DEFAULT 0,
  day             date NOT NULL,
  gross           bigint NOT NULL,
  rot             bigint NOT NULL DEFAULT 0,
  insurer_due     bigint NOT NULL DEFAULT 0,
  insurer_paid_on date,
  voucher_id      integer REFERENCES vouchers(id),
  CHECK (labour + material > 0)
);
