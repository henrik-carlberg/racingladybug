import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/dental';
import { fkPaidAction, recognizeAction, subAction, treatmentAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Tandvard({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Tandvård</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Tandvård är undantagen från moms. Statligt tandvårdsstöd dras av på patientens räkning och begärs från Försäkringskassan, som betalar i efterhand –
        till dess är stödet en fordran. Frisktandvård betalas i förskott och intäktsförs med lika stor del varje månad.</p>
      <div className="row small"><span>Väntar på Försäkringskassan <b className="td-fkopen">{kr(o.fkOpen)}</b> kr</span></div>
      <h2>Behandlingar</h2>
      <form action={treatmentAction.bind(null, id)} className="row td-new">
        <input name="patient" placeholder="Patient" maxLength={200} required aria-label="Patient" />
        <input type="date" name="treated_on" defaultValue={t} aria-label="Datum" />
        <input name="fee" placeholder="Arvode (kr)" inputMode="decimal" required aria-label="Arvode" />
        <input name="subsidy" placeholder="Tandvårdsstöd (kr)" inputMode="decimal" aria-label="Tandvårdsstöd" />
        {bank}<button>Bokför behandling</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Patient</th><th className="num">Arvode</th><th className="num">Tandvårdsstöd</th><th></th></tr></thead>
        <tbody>{o.treatments.map((x) => <tr key={x.id} className="td-treatment" data-patient={x.patient}>
          <td>{x.treated_on}</td><td>{x.patient}</td><td className="num">{kr(x.fee)}</td><td className="num">{x.subsidy ? kr(x.subsidy) : '–'}</td>
          <td>{x.fk_paid_on ? <span className="good">Utbetalt {x.fk_paid_on}</span> : x.fkOpen && <form action={fkPaidAction.bind(null, id, x.id)} className="row">
            {x.fkLate && <span className="bad">Försenad</span>}<input type="hidden" name="date" value={t} />{bank}<button className="secondary">Stödet mottaget</button></form>}</td></tr>)}
          {!o.treatments.length && <tr><td colSpan={5} className="muted">Inga behandlingar.</td></tr>}</tbody></table>
      <h2>Frisktandvård</h2>
      <table className="small"><thead><tr><th>Patient</th><th>Start</th><th className="num">Belopp</th><th>Intäktsfört</th><th className="num">Kvar i förskott</th><th></th></tr></thead>
        <tbody>{o.subs.map((s) => <tr key={s.id} className="td-sub" data-patient={s.patient}><td>{s.patient}</td><td>{s.start_on}</td><td className="num">{kr(s.total)}</td>
          <td>{s.recognized} av {s.months} mån</td><td className="num td-left">{kr(s.left)}</td>
          <td>{s.due ? <form action={recognizeAction.bind(null, id, s.id)}><button className="secondary">Intäktsför {kr(s.nextAmount)} kr</button></form> : s.next ? <span className="muted">Nästa {s.next}</span> : <span className="good">Klar</span>}</td></tr>)}
          {!o.subs.length && <tr><td colSpan={6} className="muted">Inga avtal.</td></tr>}</tbody></table>
      <form action={subAction.bind(null, id)} className="row td-subnew">
        <input name="patient" placeholder="Patient" maxLength={200} required aria-label="Patient" />
        <input name="total" placeholder="Betalt i förskott (kr)" inputMode="decimal" required aria-label="Belopp" />
        <input name="months" placeholder="Månader" defaultValue="12" inputMode="numeric" aria-label="Månader" style={{ maxWidth: '5rem' }} />
        <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" />
        {bank}<button className="secondary">Lägg till avtal</button>
      </form>
    </div>
  );
}
