import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/schools';
import { reportAction, unitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Schools({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Friskola och förskola</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Utbildning och barnomsorg är undantagna från moms. Hemkommunen betalar bidrag per inskrivet barn eller elev och månad och lägger till 6 % momskompensation, eftersom en enskild huvudman inte kan dra av ingående moms.
        Bidraget bokförs som momsfri intäkt och kompensationen som en egen intäkt utanför momsredovisningen. Avviker utbetalningen från elevantalet visas skillnaden – stäm av mot kommunens underlag.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      <div className="row small"><span>Bidrag hittills i år <b className="sk-year">{kr(o.year.amount)}</b> kr</span><span>Momskompensation <b className="sk-comp">{kr(o.year.compensation)}</b> kr</span></div>
      <h2>Enheter {month}</h2>
      <table className="small"><thead><tr><th>Enhet</th><th>Kommun</th><th className="num">Per barn/elev</th><th>Månadens bidrag</th></tr></thead>
        <tbody>{o.units.map((u) => <tr key={u.id} className="sk-unit" data-name={u.name} data-missing={u.missingPrev ? '1' : '0'}>
          <td><b>{u.name}</b><div className="muted">{u.label}</div>{u.missingPrev ? <div className="bad">Förra månadens bidrag saknas</div> : null}</td><td>{u.municipality}</td><td className="num">{kr(u.rate)}</td>
          <td>{u.month ? <span className="sk-done">{u.month.pupils} st · {kr(u.month.amount)} kr + {kr(u.month.compensation)} kr{u.deviation ? <span className="bad sk-dev"> avvikelse {kr(u.deviation)} kr</span> : null}</span> :
            <form action={reportAction.bind(null, id, u.id)} className="row">
              <input type="hidden" name="period" value={month} />
              <input name="pupils" placeholder="Antal" inputMode="numeric" required aria-label="Antal barn eller elever" style={{ maxWidth: '5rem' }} />
              <input name="amount" placeholder="Utbetalt (kr)" inputMode="decimal" aria-label="Utbetalt bidrag" title="Lämna tomt för antal × belopp per elev" style={{ maxWidth: '8rem' }} />
              <input type="date" name="received_on" defaultValue={today()} aria-label="Datum" />
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <button>Bokför bidrag</button>
            </form>}</td></tr>)}
          {!o.units.length && <tr><td colSpan={4} className="muted">Inga enheter.</td></tr>}</tbody></table>
      <form action={unitAction.bind(null, id)} className="row">
        <input name="name" placeholder="Enhetens namn" maxLength={200} required aria-label="Namn" />
        <select name="form" aria-label="Skolform"><option value="preschool">Förskola</option><option value="school">Grundskola</option><option value="leisure">Fritidshem</option></select>
        <input name="municipality" placeholder="Kommun" maxLength={100} required aria-label="Kommun" />
        <input name="rate" placeholder="Bidrag per barn/elev och månad (kr)" inputMode="decimal" required aria-label="Bidrag per barn eller elev" />
        <button className="secondary">Lägg till enhet</button>
      </form>
      {o.history.length > 0 && <><h2>Bokförda bidrag</h2>
        <table className="small"><thead><tr><th>Månad</th><th>Enhet</th><th className="num">Antal</th><th className="num">Bidrag</th><th className="num">Kompensation</th></tr></thead>
          <tbody>{o.history.map((h) => <tr key={h.id}><td>{h.voucher_id ? <a href={`/c/${id}/verifikationer/${h.voucher_id}`}>{h.period}</a> : h.period}</td><td>{h.unit}</td><td className="num">{h.pupils}</td><td className="num">{kr(h.amount)}</td><td className="num">{kr(h.compensation)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
