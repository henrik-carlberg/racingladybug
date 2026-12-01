import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/working-capital';

export const dynamic = 'force-dynamic';
const d = (v: number | null) => (v == null ? '–' : v.toLocaleString('sv-SE'));
const arg = (v: unknown, def: number) => Math.max(0, Math.min(120, Number(String(v ?? def).replace(',', '.')) || 0));

export default async function WorkingCapital({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const days = { dso: arg(sp.dso, 5), dio: arg(sp.dio, 5), dpo: arg(sp.dpo, 5) };
  const o = await overview(company.id, days);
  const n = o.now, y = o.yearAgo;
  const delta = (a: number | null, b: number | null | undefined) => (a == null || b == null ? '' : `${a - b > 0 ? '+' : ''}${(Math.round((a - b) * 10) / 10).toLocaleString('sv-SE')}`);
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Rörelsekapital</h1>
      <p className="small">Hur länge pengarna är bundna i verksamheten vid varje månadsslut: kundkreditdagar (kundfordringar mot omsättningen inkl. moms), lagerdagar (lager mot varukostnaden) och leverantörskreditdagar
        (leverantörsskulder mot inköpen inkl. moms), alla mot de senaste tolv månaderna. Kassacykeln är kundkredit + lager − leverantörskredit – ju kortare desto mindre kapital behövs.</p>
      <div className="row">
        <div className="card stat"><div className="label">Kundkreditdagar</div><div className="value wc-dso">{d(n.dso)}</div><div className="small muted">{delta(n.dso, y?.dso)} mot året innan</div></div>
        <div className="card stat"><div className="label">Lagerdagar</div><div className="value wc-dio">{d(n.dio)}</div><div className="small muted">{delta(n.dio, y?.dio)}</div></div>
        <div className="card stat"><div className="label">Leverantörskreditdagar</div><div className="value wc-dpo">{d(n.dpo)}</div><div className="small muted">{delta(n.dpo, y?.dpo)}</div></div>
        <div className="card stat"><div className="label">Kassacykel (dagar)</div><div className="value wc-ccc">{d(n.ccc)}</div><div className="small muted">{delta(n.ccc, y?.ccc)}</div></div>
        <div className="card stat"><div className="label">Bundet rörelsekapital</div><div className="value wc-tied">{kr(n.tied)}</div><div className="small muted">{y ? `${kr(n.tied - y.tied)} mot året innan` : ''}</div></div>
      </div>
      <h2>Vad kan frigöras?</h2>
      <form className="row card">
        <label>Kortare kundkredit (dagar)<input name="dso" defaultValue={String(days.dso)} inputMode="numeric" style={{ width: '5rem' }} /></label>
        <label>Kortare lagertid (dagar)<input name="dio" defaultValue={String(days.dio)} inputMode="numeric" style={{ width: '5rem' }} /></label>
        <label>Längre leverantörskredit (dagar)<input name="dpo" defaultValue={String(days.dpo)} inputMode="numeric" style={{ width: '5rem' }} /></label>
        <div><button className="secondary">Räkna</button></div>
      </form>
      <p className="wc-release">Kortare kundkredit frigör <strong>{kr(o.release.dso)}</strong> kr, kortare lagertid <strong>{kr(o.release.dio)}</strong> kr och längre leverantörskredit <strong>{kr(o.release.dpo)}</strong> kr – totalt <strong className="wc-release-total">{kr(o.release.total)}</strong> kr i kassan.</p>
      <h2>Månad för månad</h2>
      <table className="wc-months"><thead><tr><th>Månad</th><th className="num">Kundfordringar</th><th className="num">Lager</th><th className="num">Leverantörsskulder</th><th className="num">Kundkredit</th><th className="num">Lager</th><th className="num">Lev.kredit</th><th className="num">Kassacykel</th><th className="num">Året innan</th></tr></thead>
        <tbody>{o.months.map((m) => <tr key={m.month} className="wc-row" data-month={m.month}><td>{m.month}</td><td className="num">{kr(m.receivables)}</td><td className="num">{kr(m.inventory)}</td><td className="num">{kr(m.payables)}</td>
          <td className="num">{d(m.dso)}</td><td className="num">{d(m.dio)}</td><td className="num">{d(m.dpo)}</td><td className="num"><strong>{d(m.ccc)}</strong></td><td className="num muted">{d(m.prior?.ccc ?? null)}</td></tr>)}</tbody></table>
      <p className="small"><Link href={`/c/${company.id}/fakturor`}>Kundfakturor</Link> · <Link href={`/c/${company.id}/kunder/koncentration`}>Kundkoncentration</Link></p>
    </div>
  );
}
