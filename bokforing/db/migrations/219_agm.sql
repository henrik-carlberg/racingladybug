-- Årsstämma per räkenskapsår: stämman, kallelse, beslutad utdelning och inlämnad årsredovisning
CREATE TABLE IF NOT EXISTS agm_plans (
  company_id     integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  fiscal_year_id integer NOT NULL REFERENCES fiscal_years(id) ON DELETE CASCADE,
  meeting_id     integer REFERENCES board_meetings(id) ON DELETE SET NULL,
  notice_sent_on date,
  dividend_voucher_id integer REFERENCES vouchers(id) ON DELETE SET NULL,
  filed_on       date,
  PRIMARY KEY (company_id, fiscal_year_id)
);
