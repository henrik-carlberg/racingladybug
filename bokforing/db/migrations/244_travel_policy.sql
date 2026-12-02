-- Resepolicy för utlägg: beloppsgränser per konto, ord som inte ersätts (t.ex. alkohol) och kvitto över en viss summa
CREATE TABLE IF NOT EXISTS travel_policies (
  company_id      integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  rules           jsonb NOT NULL DEFAULT '[]',
  forbidden_words text[] NOT NULL DEFAULT '{}',
  receipt_over    bigint
);
