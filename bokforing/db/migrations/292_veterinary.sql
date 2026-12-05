-- Veterinärklinik: djurägare och djur, besök med behandlingar och läkemedel, direktreglering med djurförsäkring
CREATE TABLE IF NOT EXISTS vet_patients (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  owner       text NOT NULL,
  animal      text NOT NULL,
  species     text NOT NULL DEFAULT '',
  insurer     text,
  fixed_excess bigint NOT NULL DEFAULT 0 CHECK (fixed_excess >= 0),
  excess_pct  integer NOT NULL DEFAULT 0 CHECK (excess_pct BETWEEN 0 AND 100),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vet_visits (
  id               serial PRIMARY KEY,
  company_id       integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  patient_id       integer NOT NULL REFERENCES vet_patients(id) ON DELETE CASCADE,
  visit_on         date NOT NULL,
  note             text NOT NULL DEFAULT '',
  services         bigint NOT NULL CHECK (services >= 0),
  drugs            bigint NOT NULL CHECK (drugs >= 0),
  vat              bigint NOT NULL CHECK (vat >= 0),
  owner_part       bigint NOT NULL CHECK (owner_part >= 0),
  insurer_part     bigint NOT NULL CHECK (insurer_part >= 0),
  owner_paid_on    date,
  insurer_paid_on  date,
  insurer_denied_on date,
  voucher_id       integer REFERENCES vouchers(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (services + drugs > 0),
  CHECK (owner_part + insurer_part = services + drugs + vat)
);
