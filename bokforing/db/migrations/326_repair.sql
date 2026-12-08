-- Reparationer: 12 % moms på cykel-, sko-, läder-, kläd- och linnereparationer, 25 % på övrigt och nya varor, ej uthämtade saker och försäljning efter underrättelse
CREATE TABLE IF NOT EXISTS rp_orders (
  id           serial PRIMARY KEY,
  company_id   integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer     text NOT NULL,
  item         text NOT NULL,
  category     text NOT NULL CHECK (category IN ('bike','shoe','leather','clothes','linen','other')),
  price        bigint NOT NULL CHECK (price > 0),
  received_on  date NOT NULL,
  notified_on  date,
  collected_on date,
  goods        bigint NOT NULL DEFAULT 0,
  sold_on      date,
  sale_price   bigint,
  surplus      bigint NOT NULL DEFAULT 0,
  voucher_id   integer REFERENCES vouchers(id)
);
