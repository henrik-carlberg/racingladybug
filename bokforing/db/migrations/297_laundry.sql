-- Tvätteri och textilservice: tvättordrar med förskott, ej hämtade plagg och hyrtextil per månad
CREATE TABLE IF NOT EXISTS laundry_orders (
  id            serial PRIMARY KEY,
  company_id    integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer      text NOT NULL,
  ticket        text NOT NULL,
  received_on   date NOT NULL,
  gross         bigint NOT NULL CHECK (gross > 0),
  net           bigint NOT NULL CHECK (net > 0),
  vat           bigint NOT NULL CHECK (vat >= 0),
  prepaid_on    date,
  ready_on      date,
  picked_on     date,
  forfeited_on  date,
  voucher_id    integer REFERENCES vouchers(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, ticket)
);
CREATE TABLE IF NOT EXISTS laundry_rentals (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer    text NOT NULL,
  items       text NOT NULL,
  monthly     bigint NOT NULL CHECK (monthly > 0),
  start_on    date NOT NULL,
  ended_on    date,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS laundry_rental_invoices (
  id          serial PRIMARY KEY,
  company_id  integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  rental_id   integer NOT NULL REFERENCES laundry_rentals(id) ON DELETE CASCADE,
  period      text NOT NULL CHECK (period ~ '^\d{4}-\d{2}$'),
  net         bigint NOT NULL,
  vat         bigint NOT NULL,
  voucher_id  integer REFERENCES vouchers(id),
  UNIQUE (rental_id, period)
);
