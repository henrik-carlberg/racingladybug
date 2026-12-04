import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/home-care';
import { clientAction, extraAction, monthAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (n: number) => String(n).replace('.', ',');

export default async function HomeCare({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Hemtjänst enligt LOV</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kommunen ersätter utförd tid upp till den tid som är beviljad i biståndsbeslutet. Hemtjänst är social omsorg och därför momsfri. Tid utöver beslutet ersätts inte – den syns som avvikelse så att ni kan begära ett nytt beslut.
        Tjänster som brukaren köper privat, t.ex. extra städning, är momspliktiga med 25 % och kan ge RUT-avdrag (högst 75 000 kr per person och år). Brukare anges med en kod, inte personnummer.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      <p className="small">Fakturerat kommunen {month}: <b className="ht-total">{kr(o.total)}</b> kr</p>
      <h2>Brukare</h2>
      <table className="small"><thead><tr><th>Brukare</th><th>Kommun</th><th className="num">Beviljat</th><th className="num">Per timme</th><th>Utförd tid {month}</th></tr></thead>
        <tbody>{o.clients.map((c) => <tr key={c.id} className="ht-client" data-code={c.code} data-missing={c.missingPrev ? '1' : '0'}>
          <td><b>{c.code}</b>{c.missingPrev ? <div className="bad">Förra månaden är inte rapporterad</div> : null}{c.rutUsed ? <div className="muted">RUT i år {kr(c.rutUsed)} kr</div> : null}</td>
          <td>{c.municipality}</td><td className="num">{h(c.granted_hours)} h</td><td className="num">{kr(c.hourly_rate)}</td>
          <td>{c.month ? <span className="ht-done">{h(c.month.performed_hours)} h (<span className="ht-pct">{h(c.pct ?? 0)} %</span>) · {kr(c.month.amount)} kr{c.over ? <span className="bad ht-over"> {h(c.over)} h över beslutet</span> : null}</span> :
            !c.active ? <span className="muted">Beslutet gäller inte</span> :
            <form action={monthAction.bind(null, id, c.id)} className="row">
              <input type="hidden" name="period" value={month} />
              <input name="performed_hours" placeholder="Utförda timmar" inputMode="decimal" required aria-label="Utförda timmar" style={{ maxWidth: '7rem' }} />
              <input type="date" name="date" defaultValue={today()} aria-label="Fakturadatum" />
              <button>Rapportera</button>
            </form>}</td></tr>)}
          {!o.clients.length && <tr><td colSpan={5} className="muted">Inga brukare.</td></tr>}</tbody></table>
      <form action={clientAction.bind(null, id)} className="row">
        <input name="code" placeholder="Brukarkod" maxLength={40} required aria-label="Brukarkod" style={{ maxWidth: '8rem' }} />
        <input name="municipality" placeholder="Kommun" maxLength={100} required aria-label="Kommun" />
        <input name="granted_hours" placeholder="Beviljade h/mån" inputMode="decimal" required aria-label="Beviljade timmar per månad" style={{ maxWidth: '8rem' }} />
        <input name="hourly_rate" placeholder="Ersättning/h (kr)" inputMode="decimal" required aria-label="Ersättning per timme" style={{ maxWidth: '8rem' }} />
        <label className="small">Från<input type="date" name="start_on" defaultValue={`${month}-01`} required /></label>
        <label className="small">Till<input type="date" name="end_on" /></label>
        <button className="secondary">Lägg till brukare</button>
      </form>
      {o.clients.length > 0 && <><h2>Tilläggstjänster</h2>
        <form action={extraAction.bind(null, id)} className="card row ht-extra">
          <select name="client_id" aria-label="Brukare">{o.clients.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select>
          <input name="description" placeholder="Tjänst" maxLength={200} required aria-label="Tjänst" />
          <input name="amount" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '9rem' }} />
          <label className="small"><input type="checkbox" name="rut" /> RUT</label>
          <input type="date" name="done_on" defaultValue={today()} aria-label="Datum" />
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
          <button>Bokför tilläggstjänst</button>
        </form>
        {o.extras.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Brukare</th><th>Tjänst</th><th className="num">Pris</th><th className="num">Moms</th><th className="num">RUT</th></tr></thead>
          <tbody>{o.extras.map((e) => <tr key={e.id} className="ht-extra-row"><td>{e.voucher_id ? <a href={`/c/${id}/verifikationer/${e.voucher_id}`}>{e.done_on}</a> : e.done_on}</td><td>{e.client}</td><td>{e.description}</td><td className="num">{kr(e.amount)}</td><td className="num">{kr(e.vat)}</td><td className="num">{kr(e.rut)}</td></tr>)}</tbody></table>}</>}
    </div>
  );
}
