-- Bilbärgning: bärgning per km och timme 25 %, assistansärenden med självrisk hos ägaren och resten som fordran på bolaget, uppställning per dygn
CREATE TABLE IF NOT EXISTS tw_jobs (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  regno            text NOT NULL,
  owner            text NOT NULL,
  day              date NOT NULL,
  km               numeric(8,1) NOT NULL DEFAULT 0,
  hours            numeric(5,2) NOT NULL DEFAULT 0,
  net              bigint NOT NULL CHECK (net > 0),
  gross            bigint NOT NULL,
  insurer          text,
  customer_due     bigint NOT NULL,
  insurer_due      bigint NOT NULL DEFAULT 0,
  insurer_paid_on  date,
  stored           boolean NOT NULL DEFAULT false,
  storage_rate     bigint NOT NULL DEFAULT 0,
  released_on      date,
  storage_gross    bigint NOT NULL DEFAULT 0,
  voucher_id       integer REFERENCES vouchers(id)
);
