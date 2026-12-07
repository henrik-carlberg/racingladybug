import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { addDays, kr, today } from '@/lib/format';
import { overview } from '@/lib/services/garden';
import { UNPAID_WARN_DAYS } from '@/lib/garden';
import { calloutAction, contractAction, jobAction, paidAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Tradgard({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Trädgård och snöröjning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Trädgårdsarbete åt privatpersoner ger RUT på arbetet – växter och material ingår inte. Snöröjningsavtal faktureras i förskott och intäktsförs jämnt november–mars.
        Extra utryckningar faktureras för sig. Obetalda avtal markeras från {UNPAID_WARN_DAYS} dagar före säsongsstart och under säsongen.</p>
      <h2>Trädgårdsarbete</h2>
      <form action={jobAction.bind(null, id)} className="row gd-job">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" defaultValue="private" aria-label="Kundtyp"><option value="private">Privatperson (RUT)</option><option value="business">Företag eller förening</option></select>
        <input name="pnr" placeholder="Köparens personnummer (RUT)" maxLength={15} aria-label="Personnummer" autoComplete="off" />
        <input name="labour" placeholder="Arbete exkl. moms (kr)" inputMode="decimal" required aria-label="Arbete" />
        <input name="plants" placeholder="Växter/material exkl. moms" inputMode="decimal" aria-label="Växter och material" />
        <input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Kund</th><th className="num">Arbete</th><th className="num">Växter</th><th className="num">Moms</th><th className="num">RUT</th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="gd-jobrow" data-customer={j.customer}><td>{j.day}</td><td>{j.customer}{j.pnr && <span className="muted"> · {j.pnr}</span>}</td><td className="num">{kr(j.labour)}</td>
          <td className="num">{kr(j.plants)}</td><td className="num">{kr(j.vat)}</td><td className="num gd-rut">{kr(j.rut)}</td></tr>)}</tbody></table>

      <h2>Snöröjningsavtal</h2>
      <form action={contractAction.bind(null, id)} className="row gd-contract">
        <input name="customer" placeholder="Kund (företag/förening)" maxLength={200} required aria-label="Kund" />
        <input name="season" defaultValue={String(o.cur)} inputMode="numeric" aria-label="Säsong (startår)" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Säsongsavgift inkl. moms (kr)" inputMode="decimal" required aria-label="Säsongsavgift" />
        <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" /><input type="date" name="due_on" defaultValue={addDays(t, 30)} aria-label="Förfallodag" />
        <button className="secondary">Fakturera avtal</button>
      </form>
      <table className="small"><thead><tr><th>Säsong</th><th>Kund</th><th className="num">Avgift</th><th>Förfaller</th><th>Utryckningar</th><th></th></tr></thead>
        <tbody>{o.contracts.map((c) => <tr key={c.id} className="gd-crow" data-customer={c.customer}><td>{c.season}/{c.season + 1}</td><td>{c.customer}</td><td className="num">{kr(c.gross)}</td>
          <td>{c.due_on}{c.warn && <span className="bad gd-warn"> Obetald inför eller under säsongen</span>}</td>
          <td>{c.callouts ? `${c.callouts.n} st, ${kr(c.callouts.gross)} kr` : ''}
            <form action={calloutAction.bind(null, id, c.id)} className="row gd-callout"><input name="description" placeholder="Utryckning" maxLength={200} aria-label="Utryckning" /><input name="gross" placeholder="Inkl. moms" inputMode="decimal" aria-label="Belopp" style={{ maxWidth: '7rem' }} />
              <input type="hidden" name="day" value={t} /><button className="secondary">Fakturera utryckning</button></form></td>
          <td>{c.paid_on ? <span className="good">Betald {c.paid_on}</span> : <form action={paidAction.bind(null, id, c.id)} className="row"><input type="hidden" name="date" value={t} />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Betald</button></form>}</td></tr>)}</tbody></table>
      <h3>Intäktsföring per säsong</h3>
      <table className="small"><thead><tr><th>Säsong</th><th className="num">Förskott</th><th className="num">Intäktsfört</th><th className="num">Kvar</th><th>Nästa månad</th><th></th></tr></thead>
        <tbody>{o.seasons.map((s) => <tr key={s.season} className="gd-season" data-season={s.season}><td>{s.season}/{s.season + 1}</td><td className="num">{kr(s.net)}</td><td className="num">{kr(s.done)}</td><td className="num gd-left">{kr(s.remaining)}</td>
          <td>{s.next ?? 'Klar'}{s.next && ` (${kr(s.amount)} kr)`}</td>
          <td>{s.due && <form action={recognizeAction.bind(null, id)}><input type="hidden" name="season" value={s.season} /><button className="secondary">Intäktsför {s.next}</button></form>}</td></tr>)}</tbody></table>
    </div>
  );
}
