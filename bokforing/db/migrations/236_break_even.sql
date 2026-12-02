-- Nollpunktsanalys: konton som avviker från standardindelningen (40–49 rörliga, övriga rörelsekostnader fasta)
CREATE TABLE IF NOT EXISTS break_even_accounts (
  company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  account    integer NOT NULL CHECK (account BETWEEN 4000 AND 7999),
  kind       text NOT NULL CHECK (kind IN ('variable', 'fixed')),
  PRIMARY KEY (company_id, account)
);
