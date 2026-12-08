import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/coworking';
import { KINDS } from '@/lib/coworking';
import { costAction, endAction, meetingAction, memberAction, monthAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Coworking({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Coworking och kontorshotell</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Medlemskap, skrivbordsplatser och mötesrum är tjänster med 25 % moms. Ett eget kontorsrum är momsfri lokaluthyrning, utom när du har frivillig skattskyldighet för lokalen – det kräver
        att hyresgästen använder den i momspliktig verksamhet. Ingående moms på gemensamma kostnader dras av med den momspliktiga andelen av årets omsättning, nu <span className="cw-share">{String(o.share).replace('.', ',')}</span> %.</p>
      <h2>Ny medlem eller hyresgäst</h2>
      <form action={memberAction.bind(null, id)} className="row cw-new">
        <input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" /><input name="orgnr" placeholder="Org.nr" maxLength={20} aria-label="Organisationsnummer" />
        <select name="kind" aria-label="Typ">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="monthly" placeholder="Månadsavgift exkl. moms" inputMode="decimal" required aria-label="Månadsavgift" /><input type="date" name="started_on" defaultValue={t} aria-label="Start" />
        <label className="small"><input type="checkbox" name="voluntary" /> Frivillig skattskyldighet</label>
        <label className="small"><input type="checkbox" name="vat_registered" /> Hyresgästen är momsregistrerad och bedriver momspliktig verksamhet i lokalen</label>
        <button>Lägg till</button>
      </form>
      {o.members.length > 0 && <>
        <table><thead><tr><th>Namn</th><th>Typ</th><th className="num">Per månad</th><th>Moms</th><th>Period</th><th></th></tr></thead>
          <tbody>{o.members.map((m) => <tr key={m.id} className="cw-row" data-name={m.name}>
            <td>{m.name}{m.orgnr && <span className="muted small"> {m.orgnr}</span>}</td><td>{KINDS[m.kind]}</td><td className="num">{kr(m.monthly)}</td>
            <td className="cw-vat">{m.kind === 'desk' ? '25 %' : m.voluntary ? '25 % (frivillig)' : 'Momsfri'}</td>
            <td>{m.started_on}{m.ended_on ? ` – ${m.ended_on}` : ''}{m.behind && <span className="bad cw-behind"> Ej fakturerad {o.prev}</span>}</td>
            <td>{!m.ended_on && <form action={endAction.bind(null, id, m.id)} className="row cw-end"><input type="date" name="ended_on" defaultValue={t} aria-label="Slut" /><button className="secondary">Avsluta</button></form>}</td>
          </tr>)}</tbody></table>
        <form action={monthAction.bind(null, id)} className="row cw-month"><input name="month" defaultValue={o.prev} aria-label="Månad" style={{ maxWidth: '7rem' }} /><button>Fakturera månaden</button></form>
      </>}
      <div className="row" style={{ alignItems: 'flex-start', gap: '2rem' }}>
        <div><h2>Mötesrum</h2><form action={meetingAction.bind(null, id)} className="row cw-meeting">
          <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '5rem' }} />
          <input name="rate" placeholder="Timpris exkl. moms" inputMode="decimal" required aria-label="Timpris" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Fakturera</button></form></div>
        <div><h2>Gemensam kostnad</h2><form action={costAction.bind(null, id)} className="row cw-cost">
          <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" /><input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <input name="vat" placeholder="Moms" inputMode="decimal" aria-label="Moms" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Bokför</button></form></div>
      </div>
      {o.costs.length > 0 && <table><thead><tr><th>Datum</th><th>Kostnad</th><th className="num">Moms</th><th className="num">Avdragen</th></tr></thead>
        <tbody>{o.costs.map((c) => <tr key={c.id}><td>{c.day}</td><td>{c.description}</td><td className="num">{kr(c.vat)}</td><td className="num">{kr(c.deductible)}</td></tr>)}</tbody></table>}
    </div>
  );
}
