import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/veterinary';
import { denyAction, paidAction, patientAction, visitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Veterinar({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Veterinärklinik</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Djursjukvård är momspliktig med 25 % – både behandling och läkemedel. Vid direktreglering betalar djurägaren självrisken (fast belopp plus en procent av resten) och försäkringsbolaget betalar resten direkt till kliniken.
        Hela tjänsten säljs till djurägaren, så momsen räknas på hela beloppet och försäkringsbolagets del bokförs som en egen fordran. Nekar bolaget flyttas deras del till djurägaren.</p>
      <div className="row small"><span>Fordran på försäkringsbolag <b className="vt-insurer-open">{kr(o.insurerOpen)}</b> kr</span><span>Fordran på djurägare <b className="vt-owner-open">{kr(o.ownerOpen)}</b> kr</span></div>
      <h2>Besök</h2>
      <table className="small"><thead><tr><th>Datum</th><th>Djur</th><th className="num">Totalt</th><th>Djurägaren</th><th>Försäkringsbolaget</th></tr></thead>
        <tbody>{o.visits.map((v) => <tr key={v.id} className="vt-visit" data-animal={v.animal} data-late={v.insurerLate ? '1' : '0'}>
          <td>{v.visit_on}</td><td>{v.animal} <span className="muted">({v.owner})</span>{v.note ? <div className="muted">{v.note}</div> : null}</td>
          <td className="num">{kr(v.services + v.drugs + v.vat)}</td>
          <td><span className="vt-owner">{kr(v.owner_part)}</span> kr {v.ownerOpen ? <form action={paidAction.bind(null, id, v.id)} className="row"><input type="hidden" name="from" value="owner" /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form> : v.owner_paid_on ? <span className="good">betald</span> : null}</td>
          <td>{v.insurer_denied_on ? <span className="muted vt-denied">Nekad {v.insurer_denied_on}</span> : v.insurer_part ? <><span className="vt-insurer">{kr(v.insurer_part)}</span> kr {v.insurer}
            {v.insurerOpen ? <div className="row">{v.insurerLate ? <span className="bad">Obetald över 30 dagar</span> : null}
              <form action={paidAction.bind(null, id, v.id)} className="row"><input type="hidden" name="from" value="insurer" /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Ersättning mottagen</button></form>
              {!v.owner_paid_on && <form action={denyAction.bind(null, id, v.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Nekad</button></form>}</div> : <span className="good"> betald</span>}</> : <span className="muted">–</span>}</td></tr>)}
          {!o.visits.length && <tr><td colSpan={5} className="muted">Inga besök.</td></tr>}</tbody></table>
      <h2>Patienter</h2>
      <table className="small"><thead><tr><th>Djur</th><th>Försäkring</th><th>Nytt besök</th></tr></thead>
        <tbody>{o.patients.map((p) => <tr key={p.id} className="vt-patient" data-animal={p.animal}><td><b>{p.animal}</b> {p.species} <span className="muted">({p.owner})</span></td>
          <td>{p.insurer ? `${p.insurer}, självrisk ${kr(p.fixed_excess)} kr + ${p.excess_pct} %` : <span className="muted">Ingen</span>}</td>
          <td><form action={visitAction.bind(null, id, p.id)} className="row"><input type="date" name="visit_on" defaultValue={t} aria-label="Besöksdatum" />
            <input name="services" placeholder="Behandling exkl. moms" inputMode="decimal" aria-label="Behandling" style={{ maxWidth: '9rem' }} />
            <input name="drugs" placeholder="Läkemedel exkl. moms" inputMode="decimal" aria-label="Läkemedel" style={{ maxWidth: '9rem' }} />
            <input name="note" placeholder="Anteckning" maxLength={500} aria-label="Anteckning" /><button className="secondary">Bokför besök</button></form></td></tr>)}
          {!o.patients.length && <tr><td colSpan={3} className="muted">Inga patienter.</td></tr>}</tbody></table>
      <form action={patientAction.bind(null, id)} className="row">
        <input name="owner" placeholder="Djurägare" maxLength={200} required aria-label="Djurägare" />
        <input name="animal" placeholder="Djurets namn" maxLength={100} required aria-label="Djurets namn" />
        <input name="species" placeholder="Art" maxLength={60} aria-label="Art" style={{ maxWidth: '7rem' }} />
        <input name="insurer" placeholder="Försäkringsbolag" maxLength={120} aria-label="Försäkringsbolag" />
        <input name="fixed_excess" placeholder="Fast självrisk (kr)" inputMode="decimal" aria-label="Fast självrisk" style={{ maxWidth: '8rem' }} />
        <input name="excess_pct" placeholder="Rörlig %" inputMode="numeric" aria-label="Rörlig självrisk" style={{ maxWidth: '5rem' }} />
        <button className="secondary">Lägg till patient</button>
      </form>
    </div>
  );
}
