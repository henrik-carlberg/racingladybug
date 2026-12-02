-- Valutakurslarm: dagliga kurser och larm när den orealiserade kursförlusten på öppna poster passerar en gräns
CREATE TABLE IF NOT EXISTS fx_rates (
  currency text NOT NULL,
  date     date NOT NULL,
  rate     numeric(14,6) NOT NULL CHECK (rate > 0),
  PRIMARY KEY (currency, date)
);
CREATE TABLE IF NOT EXISTS fx_alert_settings (
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  currency   text NOT NULL,              -- 'ALL' = totalt för alla valutor
  limit_sek  bigint NOT NULL CHECK (limit_sek > 0),
  email      boolean NOT NULL DEFAULT true,
  PRIMARY KEY (company_id, currency)
);
CREATE TABLE IF NOT EXISTS fx_alert_events (
  id         serial PRIMARY KEY,
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  currency   text NOT NULL,
  loss       bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz
);
CREATE INDEX IF NOT EXISTS fx_alert_events_open ON fx_alert_events (company_id) WHERE cleared_at IS NULL;
