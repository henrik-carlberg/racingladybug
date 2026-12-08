import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/charging';
import { entryAction, pointAction, recognizeAction, subscribeAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND: Record<string, string> = { direct: 'Laddning', roaming: 'Roaming', electricity: 'El', invest: 'Investering', grant: 'Bidrag' };

export default async function Charging({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const pending = o.subs.reduce((s, x) => s + x.pending, 0);
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Laddstationer</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Laddning säljs med 25 % moms, direkt eller via roamingoperatörer som avräknar månadsvis och drar sin avgift. Elinköp ger avdrag för ingående moms.
        Investeringsbidrag minskar laddpunktens anskaffningsvärde. Abonnemang betalas i förskott och intäktsförs över 12 månader.</p>
      <h2>Laddpunkter</h2>
      <form action={pointAction.bind(null, id)} className="row ev-point">
        <input name="name" placeholder="Laddpunkt" maxLength={100} required aria-label="Laddpunkt" /><input name="location" placeholder="Plats" maxLength={200} aria-label="Plats" /><button>Lägg till</button>
      </form>
      {o.points.length > 0 && <table><thead><tr><th>Laddpunkt</th><th className="num">Sålt kWh</th><th className="num">Intäkt</th><th className="num">Köpt kWh</th><th className="num">Elkostnad</th><th className="num">Marginal</th><th className="num">Kr/kWh sålt</th><th className="num">Kr/kWh köpt</th><th className="num">Anskaffning</th></tr></thead>
        <tbody>{o.points.map((p) => <tr key={p.id} className="ev-point-row" data-name={p.name}><td>{p.name} <span className="muted small">{p.location}</span></td><td className="num">{String(p.sold).replace('.', ',')}</td>
          <td className="num">{kr(p.revenue)}</td><td className="num">{String(p.bought).replace('.', ',')}</td><td className="num">{kr(p.cost)}</td><td className="num ev-margin">{kr(p.margin)}</td>
          <td className="num">{kr(p.pricePerKwh)}</td><td className="num">{kr(p.costPerKwh)}</td><td className="num ev-book">{kr(p.book)}</td></tr>)}</tbody></table>}
      {o.points.length > 0 && <>
        <h2>Bokför på laddpunkt</h2>
        {o.points.map((p) => <form key={p.id} action={entryAction.bind(null, id, p.id)} className="row ev-entry" data-name={p.name}>
          <strong>{p.name}</strong><select name="kind" aria-label="Typ" defaultValue="direct">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input name="amount" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" /><input name="kwh" placeholder="kWh" inputMode="decimal" aria-label="kWh" style={{ maxWidth: '6rem' }} />
          <input name="operator" placeholder="Operatör (roaming)" maxLength={100} aria-label="Operatör" /><input name="period" placeholder="Period ÅÅÅÅ-MM" defaultValue={o.last} maxLength={7} aria-label="Period" style={{ maxWidth: '6rem' }} />
          <input name="fee" placeholder="Operatörens avgift" inputMode="decimal" aria-label="Operatörens avgift" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför</button>
        </form>)}
      </>}
      {o.entries.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Laddpunkt</th><th>Typ</th><th className="num">kWh</th><th className="num">Belopp</th><th className="num">Avgift</th></tr></thead>
        <tbody>{o.entries.map((e) => <tr key={e.id} className="ev-entry-row" data-kind={e.kind}><td>{e.day}</td><td>{e.point}</td><td>{KIND[e.kind]}{e.operator && <span className="muted"> {e.operator} {e.period}</span>}</td>
          <td className="num">{e.kwh == null ? '' : String(e.kwh).replace('.', ',')}</td><td className="num">{kr(e.amount)}</td><td className="num">{e.fee ? kr(e.fee) : ''}</td></tr>)}</tbody></table>}
      <h2>Abonnemang</h2>
      <form action={subscribeAction.bind(null, id)} className="row ev-sub">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="gross" placeholder="Årsavgift inkl. moms" inputMode="decimal" required aria-label="Årsavgift" />
        <label className="small">Start <input type="date" name="starts_on" defaultValue={t} aria-label="Start" /></label><button>Bokför</button>
      </form>
      {o.subs.length > 0 && <table><thead><tr><th>Kund</th><th>Start</th><th className="num">Netto</th><th className="num">Intäktsfört</th><th className="num">Att intäktsföra</th></tr></thead>
        <tbody>{o.subs.map((s) => <tr key={s.id} className="ev-sub-row" data-customer={s.customer}><td>{s.customer}</td><td>{s.starts_on}</td><td className="num">{kr(s.net)}</td><td className="num ev-recognized">{kr(s.recognized)}</td><td className="num">{kr(s.pending)}</td></tr>)}</tbody></table>}
      {pending > 0 && <form action={recognizeAction.bind(null, id)} className="row ev-recognize"><input name="month" defaultValue={o.last} maxLength={7} aria-label="Månad" style={{ maxWidth: '6rem' }} />
        <button>Intäktsför t.o.m. månaden ({kr(pending)} kr)</button></form>}
    </div>
  );
}
