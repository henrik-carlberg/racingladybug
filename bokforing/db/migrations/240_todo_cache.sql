-- Cache för de tyngre punkterna på att göra-listan: räknas om högst var 15:e minut eller när något sparas i bolaget
CREATE TABLE IF NOT EXISTS todo_cache (
  company_id  integer PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  data        jsonb NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);
