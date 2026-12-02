-- Mål för nyckeltal: utfall mot mål per månad med trafikljus och trend
CREATE TABLE IF NOT EXISTS kpi_targets (
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  metric     text NOT NULL CHECK (metric IN ('revenue', 'gross', 'operating', 'dso', 'cash')),
  target     numeric(16,2) NOT NULL,
  PRIMARY KEY (company_id, metric)
);
