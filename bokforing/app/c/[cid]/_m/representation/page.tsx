import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { REP_LABELS } from '@/lib/business-gifts';
import { overview } from '@/lib/services/business-gifts';
import { addAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Representation({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const now = new Date().getFullYear();
  const y0 = Number(sp.year);
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= now ? y0 : now;
  const o = await overview(company.id, year);
  const id = company.id, t = o.totals;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Affärsgåvor och representation {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Gåva till affärskontakt: avdrag och moms om värdet är högst 300 kr exkl. moms per mottagare, annars inget avdrag alls. Måltider: kostnaden är inte avdragsgill men momsen får dras på underlag upp till 300 kr per person.
        Annan representation (t.ex. teater eller golf) är avdragsgill upp till 180 kr per person och enklare förtäring upp till 60 kr per person. Avdragsgill del bokförs på 6071 och resten på 6072.</p>
      <p className="small">År: {[now - 1, now].map((y) => <a key={y} href={`?year=${y}`} style={{ marginRight: '.5rem' }}>{y}</a>)}</p>
      <div className="row">
        <div className="card stat"><div className="label">Kostnad exkl. moms</div><div className="value bg-net">{kr(t.net)}</div></div>
        <div className="card stat"><div className="label">Avdragsgillt</div><div className="value bg-deductible">{kr(t.deductible)}</div></div>
        <div className="card stat"><div className="label">Ej avdragsgillt (inkl. moms)</div><div className="value bg-nondeductible">{kr(t.nonDeductible)}</div></div>
        <div className={`card stat ${t.over ? 'warn' : ''}`}><div className="label">Över gränsen</div><div className="value bg-over">{t.over}</div></div>
      </div>
      <h2>Registrera</h2>
      <form action={addAction.bind(null, id)} className="row card">
        <label>Typ<select name="kind">{Object.entries(REP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Datum<input type="date" name="given_on" defaultValue={today()} required /></label>
        <label>Kund<select name="customer_id"><option value="">–</option>{o.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Mottagare / deltagare<input name="recipient" maxLength={200} /></label>
        <label>Antal personer<input name="persons" type="number" min={1} max={10000} defaultValue={1} /></label>
        <label>Belopp exkl. moms (kr)<input name="amount_net" inputMode="decimal" required /></label>
        <label>Moms (kr)<input name="vat" inputMode="decimal" /></label>
        <label>Beskrivning<input name="description" maxLength={500} /></label>
        <label className="row"><input type="checkbox" name="book" /> Bokför</label>
        <label>Betalkonto<input name="pay_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '6rem' }} /></label>
        <div><button>Registrera</button></div>
      </form>
      <h2>Per kund</h2>
      {o.perCustomer.length === 0 ? <p className="muted small">Inget registrerat {year}.</p> : <table className="small"><thead><tr><th>Kund</th><th className="num">Antal</th><th className="num">Kostnad</th><th className="num">Avdragsgillt</th><th className="num">Ej avdragsgillt</th><th className="num">Avdragsgill moms</th></tr></thead>
        <tbody>{o.perCustomer.map((c) => <tr key={c.customer} className="bg-customer" data-customer={c.customer}><td>{c.customer}</td><td className="num">{c.count}</td><td className="num">{kr(c.net)}</td><td className="num bg-c-ded">{kr(c.deductible)}</td><td className="num bg-c-non">{kr(c.nonDeductible)}</td><td className="num">{kr(c.vatDeductible)}</td></tr>)}</tbody></table>}
      <h2>Registrerat</h2>
      <table className="small"><thead><tr><th>Datum</th><th>Typ</th><th>Kund / mottagare</th><th className="num">Personer</th><th className="num">Exkl. moms</th><th className="num">Moms</th><th className="num">Avdragsgillt</th><th className="num">Avdragsgill moms</th><th>Verifikation</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="bg-row" data-kind={r.kind} data-over={r.overLimit ? '1' : '0'}><td>{r.given_on}</td><td>{REP_LABELS[r.kind]}{r.overLimit && <span className="warn"> · över gränsen</span>}</td>
          <td>{[r.customer, r.recipient].filter(Boolean).join(' – ')}</td><td className="num">{r.persons}</td><td className="num">{kr(r.amount_net)}</td><td className="num">{kr(r.vat)}</td><td className="num bg-ded">{kr(r.deductible)}</td><td className="num bg-vded">{kr(r.vatDeductible)}</td>
          <td>{r.voucher_id ? <Link href={`/c/${id}/verifikationer/${r.voucher_id}`}>Visa</Link> : '–'}</td></tr>)}</tbody></table>
    </div>
  );
}
