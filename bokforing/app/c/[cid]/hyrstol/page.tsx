import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { QUESTIONS, RISK_LABELS } from '@/lib/chair-rental';
import { overview } from '@/lib/services/chair-rental';
import { chargeAction, paidAction, tenantAction, updateAction } from './actions';

export const dynamic = 'force-dynamic';

const F_TAX = { ok: 'Kontrollerad', missing: 'Saknas', recheck: 'Kontrollera igen' } as const;

export default async function ChairRental({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const period = today().slice(0, 7);
  const o = await overview(company.id, period);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Hyrstol</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Hyr du ut stolar i salongen till egenföretagare tar du ut 25 % moms på stolhyran. Kontrollera att hyresgästen har F-skatt när avtalet skrivs och minst en gång om året –
        saknas F-skatt kan du bli skyldig att betala skatt och arbetsgivaravgifter. Styr salongen arbetstider, priser, kassa och bokningar kan Skatteverket bedöma att det i själva verket är en anställning.</p>
      {o.overdue.length > 0 && <p className="small bad ch-overdue">{o.overdue.length} hyror har förfallit.</p>}
      <table className="small"><thead><tr><th>Hyresgäst</th><th className="num">Månadshyra</th><th>F-skatt</th><th>Risk för anställning</th><th></th></tr></thead>
        <tbody>{o.tenants.map((t) => <tr key={t.id} className="ch-tenant" data-name={t.name} data-risk={t.risk} data-ftax={t.fTaxStatus}>
          <td>{t.name}<div className="muted">{t.orgnr}, från {t.start_on}{t.end_on ? ` till ${t.end_on}` : ''}</div></td><td className="num">{kr(t.monthly_rent)}</td>
          <td className={t.fTaxStatus === 'ok' ? 'good' : 'bad'}>{F_TAX[t.fTaxStatus]}{t.f_tax_checked_on ? <div className="muted">{t.f_tax_checked_on}</div> : null}</td>
          <td className={t.risk === 'low' ? '' : 'bad'}>{RISK_LABELS[t.risk]}</td>
          <td><details><summary className="small">Ändra</summary><form action={updateAction.bind(null, id, t.id)}>
            <label className="row small"><input type="checkbox" name="f_tax" defaultChecked={t.f_tax} /> F-skatt kontrollerad i dag</label>
            {QUESTIONS.map((q) => <label key={q.key} className="row small"><input type="checkbox" name={q.key} defaultChecked={t[q.key]} /> {q.label}</label>)}
            <label className="small">Slutar<input type="date" name="end_on" defaultValue={t.end_on ?? ''} /></label>
            <button className="secondary">Spara</button></form></details></td></tr>)}
          {!o.tenants.length && <tr><td colSpan={5} className="muted">Inga stolhyresgäster.</td></tr>}</tbody></table>
      {o.toCharge > 0 && <form action={chargeAction.bind(null, id, period)}><button>Debitera stolhyra {period} ({o.toCharge} hyresgäster)</button></form>}
      <h2>Debiteringar</h2>
      <table className="small"><thead><tr><th>Månad</th><th>Hyresgäst</th><th className="num">Hyra</th><th className="num">Moms</th><th>Förfaller</th><th></th></tr></thead>
        <tbody>{o.charges.map((c) => <tr key={c.id} className="ch-charge" data-tenant={c.tenant} data-period={c.period}>
          <td>{c.voucher_id ? <a href={`/c/${id}/verifikationer/${c.voucher_id}`}>{c.period}</a> : c.period}</td><td>{c.tenant}</td><td className="num">{kr(c.net)}</td><td className="num ch-vat">{kr(c.vat)}</td>
          <td className={c.overdue ? 'bad' : ''}>{c.due_on}</td>
          <td>{c.paid_on ? <span className="good ch-paid">Betald {c.paid_on}</span> : <form action={paidAction.bind(null, id, c.id)} className="row"><input type="date" name="paid_on" defaultValue={today()} aria-label="Betald" />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Betald</button></form>}</td></tr>)}
          {!o.charges.length && <tr><td colSpan={6} className="muted">Inga debiteringar.</td></tr>}</tbody></table>
      <h2>Ny stolhyresgäst</h2>
      <form action={tenantAction.bind(null, id)} className="card">
        <div className="row">
          <label>Namn<input name="name" maxLength={200} required /></label>
          <label>Org.nr / personnr<input name="orgnr" maxLength={20} required /></label>
          <label>Månadshyra exkl. moms (kr)<input name="monthly_rent" inputMode="decimal" required /></label>
          <label>Från<input type="date" name="start_on" defaultValue={`${period}-01`} required /></label>
          <label className="row small"><input type="checkbox" name="f_tax" /> F-skatt kontrollerad</label>
        </div>
        <div className="row">{QUESTIONS.map((q) => <label key={q.key} className="row small"><input type="checkbox" name={q.key} /> {q.label}</label>)}</div>
        <button>Lägg till</button>
      </form>
    </div>
  );
}
