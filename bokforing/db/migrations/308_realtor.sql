-- Fastighetsmäklare: uppdrag med provision, handpenning som klientmedel och provisionsfaktura vid tillträde
CREATE TABLE IF NOT EXISTS realtor_listings (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  seller           text NOT NULL,
  address          text NOT NULL,
  commission_pct   numeric(5,2),
  commission_fixed bigint,
  ads              bigint NOT NULL DEFAULT 0 CHECK (ads >= 0),
  price            bigint,
  deposit          bigint NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  sold_on          date,
  access_on        date,
  closed_on        date,
  cancelled_on     date,
  voucher_id       integer REFERENCES vouchers(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((commission_pct IS NULL) <> (commission_fixed IS NULL))
);
