import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/locksmith';
import { INVOICE_DAYS, KINDS, SURCHARGES } from '@/lib/locksmith';
import { invoiceAction, jobAction, keyAction, systemAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Lassmed({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Låssmed</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Utryckning och låsöppning faktureras med 25 % moms utan ROT. Byte och installation av lås i en privatpersons bostad ger ROT-avdrag på 30 % av arbetet – ange personnumret.
        Tillägg för kväll och natt/helg läggs på arbetskostnaden. Arbeten som inte är fakturerade inom {INVOICE_DAYS} dagar markeras. Nya nycklar i ett låssystem kräver systemets behöriga beställare.</p>
      <h2>Nytt arbete</h2>
      <form action={jobAction.bind(null, id)} className="row ls-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" aria-label="Typ">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="pnr" placeholder="Personnummer (privatperson)" maxLength={20} aria-label="Personnummer" />
        <input name="hours" placeholder="Timmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '5rem' }} /><input name="rate" placeholder="Timpris exkl. moms" inputMode="decimal" aria-label="Timpris" />
        <select name="surcharge" aria-label="Tillägg">{Object.entries(SURCHARGES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="material" placeholder="Material exkl. moms" inputMode="decimal" aria-label="Material" /><input type="date" name="done_on" defaultValue={t} aria-label="Utfört" />
        <button>Spara arbete</button>
      </form>
      {o.jobs.length > 0 && <table><thead><tr><th>Kund</th><th>Arbete</th><th>Utfört</th><th className="num">Arbete</th><th className="num">Material</th><th></th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="ls-row" data-customer={j.customer}>
          <td>{j.customer}{j.pnr && <span className="muted small ls-pnr"> {j.pnr}</span>}</td><td>{KINDS[j.kind]}{j.surcharge ? <span className="muted small"> +{j.surcharge} %</span> : null}</td><td>{j.done_on}</td>
          <td className="num">{kr(j.labour)}</td><td className="num">{kr(j.material)}</td>
          <td>{j.invoiced_on ? <span className="good small">Fakturerad {j.invoiced_on}{j.rot ? `, ROT ${kr(j.rot)}` : ''}</span> : <>{j.late && <span className="bad ls-late">Ej fakturerad </span>}
            <form action={invoiceAction.bind(null, id, j.id)} className="row ls-invoice" style={{ display: 'inline-flex' }}><input type="hidden" name="date" value={t} /><button className="secondary">Fakturera</button></form></>}</td>
        </tr>)}</tbody></table>}
      <h2>Låssystem</h2>
      <form action={systemAction.bind(null, id)} className="row ls-system">
        <input name="name" placeholder="Systemnamn" maxLength={100} required aria-label="System" /><input name="owner" placeholder="Ägare" maxLength={200} required aria-label="Ägare" />
        <input name="signatory" placeholder="Behörig beställare" maxLength={200} required aria-label="Behörig beställare" /><button className="secondary">Lägg till system</button>
      </form>
      {o.systems.map((s) => <div key={s.id} className="card ls-s" data-system={s.name} style={{ marginBottom: '1rem' }}>
        <h3>{s.name} <span className="muted small">{s.owner} · behörig beställare {s.signatory} · <span className="ls-count">{s.keys.length}</span> nycklar</span></h3>
        {s.keys.length > 0 && <p className="small">{s.keys.map((k) => `Nr ${k.key_no}: ${k.holder} (${k.issued_on})`).join(' · ')}</p>}
        <form action={keyAction.bind(null, id, s.id)} className="row ls-key"><input name="holder" placeholder="Nyckelinnehavare" maxLength={200} required aria-label="Innehavare" />
          <input name="authorized_by" placeholder="Beställd av" maxLength={200} required aria-label="Beställd av" /><input type="hidden" name="date" value={t} /><button className="secondary">Lämna ut nyckel</button></form>
      </div>)}
    </div>
  );
}
