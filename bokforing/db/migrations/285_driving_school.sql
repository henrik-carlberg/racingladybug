-- Trafikskola: lektionspaket som förskott, intäkt per körd lektion och återbetalning av oanvända lektioner
CREATE TABLE IF NOT EXISTS lesson_packages (
  id             serial PRIMARY KEY,
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  student        text NOT NULL,
  lessons        integer NOT NULL CHECK (lessons BETWEEN 1 AND 200),
  price          bigint NOT NULL CHECK (price > 0),
  net            bigint NOT NULL CHECK (net > 0),
  sold_on        date NOT NULL,
  used           integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  refunded       integer NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  last_activity  date NOT NULL,
  voucher_id     integer REFERENCES vouchers(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (used + refunded <= lessons)
);
CREATE TABLE IF NOT EXISTS lesson_events (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  package_id  integer NOT NULL REFERENCES lesson_packages(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('used', 'refund')),
  count       integer NOT NULL CHECK (count > 0),
  amount      bigint NOT NULL CHECK (amount >= 0),
  happened_on date NOT NULL,
  voucher_id  integer REFERENCES vouchers(id)
);
