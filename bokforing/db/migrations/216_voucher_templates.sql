-- Verifikationsmallar och återkommande verifikationer
CREATE TABLE IF NOT EXISTS voucher_templates (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  description text NOT NULL,
  mode        text NOT NULL DEFAULT 'fixed' CHECK (mode IN ('fixed', 'percent')),
  lines       jsonb NOT NULL,              -- [{account, amount}] belopp i öre (debet +, kredit −) eller andel i procent av grundbeloppet
  base_amount bigint,                      -- grundbelopp för procentmallar vid automatisk körning (öre)
  frequency   text NOT NULL DEFAULT 'none' CHECK (frequency IN ('none', 'monthly', 'quarterly', 'yearly')),
  next_date   date,
  end_date    date,
  auto_book   boolean NOT NULL DEFAULT false,
  active      boolean NOT NULL DEFAULT true,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voucher_templates_due ON voucher_templates (active, next_date);
CREATE TABLE IF NOT EXISTS voucher_template_runs (
  id          serial PRIMARY KEY,
  template_id integer NOT NULL REFERENCES voucher_templates(id) ON DELETE CASCADE,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  date        date NOT NULL,
  status      text NOT NULL CHECK (status IN ('pending', 'booked', 'skipped')),
  voucher_id  integer REFERENCES vouchers(id) ON DELETE SET NULL,
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, date)
);
CREATE INDEX IF NOT EXISTS voucher_template_runs_company ON voucher_template_runs (company_id, status);
