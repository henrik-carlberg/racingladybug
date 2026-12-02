// Avstämning mot leverantörens saldobesked: rader med fakturanummer och öppet belopp jämförs med reskontran.
import { parseAmount } from '@/lib/money';

export interface StatementRow { number: string; amount: number }

/** Tolkar inklistrade rader: fakturanummer och belopp åtskilda av semikolon, tabb eller flera mellanslag. Rader utan belopp (rubriker) hoppas över. */
export function parseStatement(text: string): StatementRow[] {
  const out: StatementRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const parts = line.split(/;|\t|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) continue;
    const amount = parseAmount(parts[parts.length - 1].replace(/\s/g, '').replace(/kr$/i, ''));
    if (amount == null) continue;
    out.push({ number: parts[0].replace(/\s/g, ''), amount });
  }
  return out;
}

export interface OpenInvoice { id: number; number: string; open: number }

export function reconcile(theirs: StatementRow[], ours: OpenInvoice[]) {
  const norm = (s: string) => s.replace(/^0+/, '').toUpperCase();
  const used = new Set<number>();
  const matched: { number: string; amount: number }[] = [], diff: { number: string; theirs: number; ours: number }[] = [], missingHere: StatementRow[] = [];
  for (const r of theirs) {
    const o = ours.find((x) => !used.has(x.id) && norm(x.number) === norm(r.number));
    if (!o) { missingHere.push(r); continue; }
    used.add(o.id);
    if (o.open === r.amount) matched.push({ number: r.number, amount: r.amount }); else diff.push({ number: r.number, theirs: r.amount, ours: o.open });
  }
  const missingThere = ours.filter((o) => !used.has(o.id) && o.open !== 0).map((o) => ({ number: o.number, amount: o.open }));
  const theirTotal = theirs.reduce((s, r) => s + r.amount, 0), ourTotal = ours.reduce((s, o) => s + o.open, 0);
  return { matched, diff, missingHere, missingThere, theirTotal, ourTotal, ok: !diff.length && !missingHere.length && !missingThere.length };
}
