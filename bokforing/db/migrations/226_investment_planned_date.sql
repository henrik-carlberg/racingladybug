-- Planerad anskaffning för godkända investeringskalkyler (till avskrivningsprognosen)
ALTER TABLE investment_calcs ADD COLUMN IF NOT EXISTS planned_date date;
