-- Nycklar, passerkort och koder: vem som har vad, kvittens och återlämning
CREATE TABLE IF NOT EXISTS key_items (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('key', 'card', 'code')),
  label       text NOT NULL,
  serial      text NOT NULL DEFAULT '',
  employee_id integer REFERENCES employees(id) ON DELETE SET NULL,
  issued_on   date,
  receipt     boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_use', 'in_stock', 'lost')),
  note        text NOT NULL DEFAULT '',
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS key_items_company ON key_items (company_id, employee_id);
CREATE TABLE IF NOT EXISTS key_item_log (
  id         serial PRIMARY KEY,
  item_id    integer NOT NULL REFERENCES key_items(id) ON DELETE CASCADE,
  event      text NOT NULL CHECK (event IN ('issue', 'return', 'lost')),
  employee_id integer REFERENCES employees(id) ON DELETE SET NULL,
  at         date NOT NULL,
  created_by integer REFERENCES users(id) ON DELETE SET NULL
);
