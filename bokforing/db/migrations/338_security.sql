-- Bevakningsföretag: väktare med godkännande från länsstyrelsen, bevakningsuppdrag med OB, larmutryckningar och larmövervakning per månad (25 %)
CREATE TABLE IF NOT EXISTS sg_guards (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  expires_on  date NOT NULL,
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS sg_assignments (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  guard_id    integer NOT NULL REFERENCES sg_guards(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('guarding','callout')),
  day         date NOT NULL,
  hours       numeric(5,2) NOT NULL DEFAULT 0,
  ob_hours    numeric(5,2) NOT NULL DEFAULT 0,
  net         bigint NOT NULL CHECK (net > 0),
  voucher_id  integer REFERENCES vouchers(id)
);
CREATE TABLE IF NOT EXISTS sg_subscriptions (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  site        text NOT NULL,
  monthly     bigint NOT NULL CHECK (monthly > 0),
  starts_on   date NOT NULL DEFAULT current_date,
  active      boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sg_sub_invoices (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  subscription_id  integer NOT NULL REFERENCES sg_subscriptions(id) ON DELETE CASCADE,
  month            text NOT NULL,
  net              bigint NOT NULL,
  voucher_id       integer REFERENCES vouchers(id),
  UNIQUE (subscription_id, month)
);
