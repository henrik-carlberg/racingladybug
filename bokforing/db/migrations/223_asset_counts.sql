-- Inventering av inventarier: plats, ansvarig och inventarienummer på tillgången, och fysiska inventeringar
ALTER TABLE assets ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN IF NOT EXISTS responsible text NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN IF NOT EXISTS tag text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS asset_counts (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  date        date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  document_id integer REFERENCES documents(id) ON DELETE SET NULL,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  closed_at   timestamptz
);
CREATE TABLE IF NOT EXISTS asset_count_items (
  count_id   integer NOT NULL REFERENCES asset_counts(id) ON DELETE CASCADE,
  asset_id   integer NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  result     text CHECK (result IN ('found', 'missing', 'damaged')),
  location   text NOT NULL DEFAULT '',
  note       text NOT NULL DEFAULT '',
  checked_by integer REFERENCES users(id) ON DELETE SET NULL,
  checked_at timestamptz,
  PRIMARY KEY (count_id, asset_id)
);
