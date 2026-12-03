-- Personalköp: anställdas köp av bolagets varor och tjänster med förmån för rabatt utöver kundrabatt
CREATE TABLE IF NOT EXISTS staff_purchases (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id      integer NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  bought_on        date NOT NULL,
  description      text NOT NULL,
  list_price       bigint NOT NULL CHECK (list_price > 0),        -- ordinarie pris inkl. moms
  customer_discount numeric(5,2) NOT NULL DEFAULT 0 CHECK (customer_discount >= 0 AND customer_discount < 100),
  cost_price       bigint NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  paid_price       bigint NOT NULL CHECK (paid_price >= 0),
  deduct_from_pay  boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_purchases_co ON staff_purchases(company_id, bought_on);
