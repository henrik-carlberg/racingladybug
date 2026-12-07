import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/healthcare';
import { adjustAction, saleAction, treatmentAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Healthcare({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const year = typeof sp.year === 'string' && /^\d{4}$/.test(sp.year) ? Number(sp.year) : Number(today().slice(0, 4));
  const o = await overview(company.id, year);
  const id = company.id;
  const kronor = (n: number) => (n / 100).toFixed(2).replace('.', ',');
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Vård och tandvård</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Sjukvård och tandvård med medicinskt syfte är undantagna från moms – det gäller både patientavgifter och ersättning från regionen. Estetiska behandlingar utan medicinskt syfte, som botox, fillers och tandblekning, är momspliktiga med 25 %.
        Har verksamheten båda delarna får gemensam ingående moms bara dras av med den momspliktiga andelen av omsättningen. Andelen räknas fram för året och den ej avdragsgilla delen bokförs som kostnad.</p>
      <form className="row small" method="get"><input name="year" defaultValue={year} inputMode="numeric" aria-label="År" style={{ maxWidth: '5rem' }} /><button className="secondary">Visa</button></form>
      <h2>Behandlingar</h2>
      <table className="small"><thead><tr><th>Behandling</th><th>Kategori</th><th className="num">Pris</th></tr></thead>
        <tbody>{o.treatments.map((t) => <tr key={t.id} className="hc-treatment" data-name={t.name} data-suspicious={t.suspicious ? '1' : '0'}>
          <td>{t.name}{t.suspicious ? <div className="bad small">Namnet tyder på estetisk behandling – kontrollera det medicinska syftet</div> : null}</td><td>{t.label}</td><td className="num">{kr(t.price)}</td></tr>)}
          {!o.treatments.length && <tr><td colSpan={3} className="muted">Inga behandlingar.</td></tr>}</tbody></table>
      <form action={treatmentAction.bind(null, id)} className="row">
        <input name="name" placeholder="Behandling" maxLength={200} required aria-label="Behandling" />
        <select name="category" aria-label="Kategori"><option value="medical">Sjukvård (momsfri)</option><option value="dental">Tandvård (momsfri)</option><option value="aesthetic">Estetisk behandling (25 % moms)</option></select>
        <input name="price" placeholder="Pris (kr)" inputMode="decimal" aria-label="Pris" style={{ maxWidth: '7rem' }} />
        <button className="secondary">Lägg till behandling</button>
      </form>
      {o.treatments.length > 0 && <><h2>Registrera försäljning</h2>
        <form action={saleAction.bind(null, id)} className="card row">
          <select name="treatment_id" aria-label="Behandling">{o.treatments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          <select name="payer" aria-label="Betalare"><option value="patient">Patient</option><option value="region">Regionen</option></select>
          <label className="small">Belopp (kr)<input name="amount" inputMode="decimal" placeholder="Listpris om tomt" /></label>
          <label className="small">Datum<input type="date" name="sold_on" defaultValue={today()} required /></label>
          <label className="small">Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
          <button>Bokför</button>
        </form></>}
      <h2>Avdragsandel {year}</h2>
      <div className="row small">
        <span>Momspliktig omsättning <b className="hc-taxable">{kr(o.taxable)}</b> kr</span><span>Momsfri omsättning <b className="hc-exempt">{kr(o.exempt)}</b> kr</span>
        <span>Avdragsandel <b className="hc-share">{o.share} %</b></span>
      </div>
      {o.adjustment ? <p className="small good hc-adjusted">Jämkning bokförd: gemensam ingående moms {kr(o.adjustment.common_vat)} kr, andel {o.adjustment.share_pct} %, ej avdragsgill {kr(o.adjustment.non_deductible)} kr.</p> : null}
      {(o.taxable > 0 || o.exempt > 0) && <form action={adjustAction.bind(null, id, year)} className="row">
        <label className="small">Gemensam ingående moms (kr)<input name="common_vat" inputMode="decimal" defaultValue={kronor(o.adjustment?.common_vat ?? o.inputVat)} /></label>
        <label className="small">Datum<input type="date" name="date" defaultValue={`${year}-12-31` < today() ? `${year}-12-31` : today()} /></label>
        <button className="secondary">{o.adjustment ? 'Uppdatera jämkning' : 'Bokför jämkning'}</button>
      </form>}
      {o.sales.length > 0 && <><h2>Försäljning {year}</h2>
        <table className="small"><thead><tr><th>Datum</th><th>Behandling</th><th>Betalare</th><th className="num">Belopp</th><th className="num">Moms</th></tr></thead>
          <tbody>{o.sales.map((s) => <tr key={s.id} className="hc-sale" data-treatment={s.treatment}>
            <td>{s.voucher_id ? <a href={`/c/${id}/verifikationer/${s.voucher_id}`}>{s.sold_on}</a> : s.sold_on}</td><td>{s.treatment}</td><td>{s.payer === 'region' ? 'Regionen' : 'Patient'}</td>
            <td className="num">{kr(s.net)}</td><td className="num">{kr(s.vat)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
