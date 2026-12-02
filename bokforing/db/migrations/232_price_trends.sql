-- Prisutveckling hos leverantörer: jämförelse mot den inflation (KPI-förändring) som bolaget anger
CREATE TABLE IF NOT EXISTS price_trend_settings (
  company_id    integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  inflation_pct numeric(5,2) NOT NULL DEFAULT 2.00 CHECK (inflation_pct BETWEEN -20 AND 50)
);
ALTER TABLE savings_actions ADD COLUMN IF NOT EXISTS supplier_id integer REFERENCES suppliers(id) ON DELETE SET NULL;
