import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { REP_LABELS, repLines, splitRepresentation, type RepKind } from '@/lib/business-gifts';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';

const KINDS = Object.keys(REP_LABELS) as RepKind[];

export async function overview(companyId: number, year: number) {
  const [rows, customers] = await Promise.all([
    sql<{ id: number; kind: RepKind; given_on: string; customer_id: number | null; customer: string | null; recipient: string; persons: number; amount_net: number; vat: number; description: string; voucher_id: number | null }[]>`
      SELECT g.id, g.kind, to_char(g.given_on,'YYYY-MM-DD') AS given_on, g.customer_id, c.name AS customer, g.recipient, g.persons, g.amount_net::float8 AS amount_net, g.vat::float8 AS vat, g.description, g.voucher_id
      FROM business_gifts g LEFT JOIN customers c ON c.id = g.customer_id AND c.company_id = g.company_id
      WHERE g.company_id = ${companyId} AND extract(year FROM g.given_on) = ${year} ORDER BY g.given_on DESC, g.id DESC`,
    sql<{ id: number; name: string }[]>`SELECT id, name FROM customers WHERE company_id = ${companyId} ORDER BY name LIMIT 500`,
  ]);
  const list = rows.map((r) => ({ ...r, ...splitRepresentation(r.kind, r.amount_net, r.vat, r.persons) }));
  const per = new Map<string, { customer: string; count: number; net: number; deductible: number; nonDeductible: number; vatDeductible: number }>();
  for (const r of list) {
    const k = r.customer ?? (r.recipient || 'Utan kund');
    const x = per.get(k) ?? { customer: k, count: 0, net: 0, deductible: 0, nonDeductible: 0, vatDeductible: 0 };
    x.count++; x.net += r.amount_net; x.deductible += r.deductible; x.nonDeductible += r.nonDeductible; x.vatDeductible += r.vatDeductible; per.set(k, x);
  }
  const sum = (k: 'amount_net' | 'deductible' | 'nonDeductible' | 'vatDeductible') => list.reduce((a, r) => a + r[k], 0);
  return { year, rows: list, customers, perCustomer: [...per.values()].sort((a, b) => b.net - a.net),
    totals: { net: sum('amount_net'), deductible: sum('deductible'), nonDeductible: sum('nonDeductible'), vatDeductible: sum('vatDeductible'), over: list.filter((r) => r.overLimit).length } };
}

export async function add(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as RepKind;
  if (!KINDS.includes(kind)) throw new ValidationError('Ogiltig typ');
  const givenOn = date(input, 'given_on', 'Datum');
  const net = parseAmount(str(input, 'amount_net'));
  if (net == null || net <= 0) throw new ValidationError('Ange belopp exklusive moms');
  const vatRaw = str(input, 'vat');
  const vat = vatRaw ? parseAmount(vatRaw) : 0;
  if (vat == null || vat < 0) throw new ValidationError('Ogiltig moms');
  if (vat > net) throw new ValidationError('Momsen kan inte vara större än beloppet');
  const persons = int(input, 'persons', 'Antal personer');
  if (persons < 1 || persons > 10000) throw new ValidationError('Antal personer ska vara 1–10 000');
  const customerId = optInt(input, 'customer_id', 'Kund');
  const recipient = str(input, 'recipient', { max: 200 }), description = str(input, 'description', { max: 500 });
  const book = input.book === 'on' || input.book === '1';
  const payAccount = book ? int(input, 'pay_account', 'Betalkonto') : 0;
  if (book && (payAccount < 1000 || payAccount > 2999)) throw new ValidationError('Betalkontot ska vara ett balanskonto (1000–2999)');
  return sql.begin(async (tx) => {
    if (customerId != null) {
      const [c] = await tx`SELECT 1 FROM customers WHERE id = ${customerId} AND company_id = ${actor.companyId}`;
      if (!c) throw new NotFoundError('Kunden');
    }
    let voucherId: number | null = null;
    if (book) {
      const s = splitRepresentation(kind, net, vat, persons);
      const v = await createVoucher(tx, { actor, date: givenOn, description: `${REP_LABELS[kind]}${recipient ? `, ${recipient}` : ''}${description ? ` – ${description}` : ''}`.slice(0, 300), sourceType: 'business_gift', lines: fromSigned(repLines(net, vat, s, payAccount)) });
      voucherId = v.id;
    }
    const [g] = await tx<{ id: number }[]>`INSERT INTO business_gifts (company_id, kind, given_on, customer_id, recipient, persons, amount_net, vat, description, voucher_id)
      VALUES (${actor.companyId}, ${kind}, ${givenOn}, ${customerId}, ${recipient}, ${persons}, ${net}, ${vat}, ${description}, ${voucherId}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'business_gift', g.id, { kind, net });
    return g.id;
  });
}
