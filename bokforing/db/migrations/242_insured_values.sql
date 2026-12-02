-- Försäkringsvärden: försäkringsbelopp och vilken egendom försäkringen avser, för jämförelse mot anläggningsregister, IT-utrustning och lager
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS insured_amount bigint;
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS covers text CHECK (covers IN ('inventarier', 'bilar', 'byggnader', 'varulager'));
