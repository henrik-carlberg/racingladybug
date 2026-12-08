import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { addDays, kr, today } from '@/lib/format';
import { overview } from '@/lib/services/cabin';
import { DEPOSIT_DAYS, PLATFORMS } from '@/lib/cabin';
import { cabinAction, settleAction, stayAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Stuguthyrning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Stuguthyrning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Korttidsuthyrning av stuga har 12 % moms, och slutstädning och sänglinne som ingår i vistelsen följer samma sats. Provision till en bokningsplattform i ett annat EU-land
        bokförs som tjänsteinköp med omvänd skattskyldighet, och provision från en svensk plattform med vanlig ingående moms. Depositionen är en skuld utan moms och skadeersättning ligger utanför momsen. Depositioner som inte är reglerade {DEPOSIT_DAYS} dagar efter avresan markeras.</p>
      <form action={cabinAction.bind(null, id)} className="row cb-cabin"><input name="name" placeholder="Ny stuga" maxLength={100} required aria-label="Stuga" /><button className="secondary">Lägg till stuga</button></form>
      {o.cabins.length > 0 && <>
        <h2>Beläggning {o.month}</h2>
        <table><thead><tr><th>Stuga</th><th className="num">Nätter</th><th className="num">Beläggning</th></tr></thead>
          <tbody>{o.cabins.map((c) => <tr key={c.id} className="cb-occ" data-cabin={c.name}><td>{c.name}</td><td className="num cb-nights">{c.booked}</td><td className="num cb-pct">{String(c.pct).replace('.', ',')} %</td></tr>)}</tbody></table>
        <h2>Ny vistelse</h2>
        <form action={stayAction.bind(null, id)} className="row cb-stay">
          <select name="cabin_id" aria-label="Stuga">{o.cabins.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input name="guest" placeholder="Gäst" maxLength={200} required aria-label="Gäst" />
          <input type="date" name="arrival" defaultValue={t} aria-label="Ankomst" /><input type="date" name="departure" defaultValue={addDays(t, 3)} aria-label="Avresa" />
          <input name="rent" placeholder="Hyra inkl. moms" inputMode="decimal" required aria-label="Hyra" /><input name="cleaning" placeholder="Städning inkl. moms" inputMode="decimal" aria-label="Städning" />
          <input name="deposit" placeholder="Deposition" inputMode="decimal" aria-label="Deposition" />
          <input name="platform" placeholder="Plattform" maxLength={100} aria-label="Plattform" />
          <select name="platform_kind" aria-label="Typ av plattform">{Object.entries(PLATFORMS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><input name="commission" placeholder="Provision exkl. moms" inputMode="decimal" aria-label="Provision" />
          <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
          <button>Bokför vistelse</button>
        </form>
      </>}
      {o.stays.length > 0 && <><h2>Vistelser</h2>
        <table><thead><tr><th>Stuga</th><th>Gäst</th><th>Period</th><th className="num">Hyra</th><th className="num">Deposition</th><th></th></tr></thead>
          <tbody>{o.stays.map((s) => <tr key={s.id} className="cb-srow" data-guest={s.guest}>
            <td>{s.cabin}</td><td>{s.guest}{s.platform && <span className="muted small"> via {s.platform}</span>}</td><td>{s.arrival} – {s.departure} ({s.nights} nätter)</td>
            <td className="num">{kr(s.rent + s.cleaning)}</td>
            <td className="num">{kr(s.deposit)}{s.settled_on && <span className="muted small"> reglerad {s.settled_on}{s.damage ? `, skada ${kr(s.damage)}` : ''}</span>}{s.late && <span className="bad cb-late"> Ej reglerad</span>}</td>
            <td>{s.canSettle && <form action={settleAction.bind(null, id, s.id)} className="row cb-settle"><input name="damage" placeholder="Skadeersättning" inputMode="decimal" aria-label="Skadeersättning" style={{ maxWidth: '9rem' }} />
              <input type="hidden" name="date" value={t} /><button className="secondary">Reglera deposition</button></form>}</td>
          </tr>)}</tbody></table></>}
      {!o.cabins.length && <p className="muted">Lägg till en stuga för att börja.</p>}
    </div>
  );
}
