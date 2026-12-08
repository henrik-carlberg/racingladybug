import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/glazier';
import { INSURER_DAYS } from '@/lib/glazier';
import { jobAction, paidAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Glasmasteri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Glasmästeri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Glasbyte faktureras med 25 % moms. I försäkringsärenden betalar kunden självrisken och försäkringsbolaget resten, som bokas som en egen fordran – obetalda efter {INSURER_DAYS} dagar markeras.
        ROT-avdrag ges för arbete i en privatpersons bostad när kunden själv betalar.</p>
      <h2>Fakturera glasarbete</h2>
      <form action={jobAction.bind(null, id)} className="row gl-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="pnr" placeholder="Personnummer (privatperson)" maxLength={20} aria-label="Personnummer" />
        <input name="insurer" placeholder="Försäkringsbolag" maxLength={200} aria-label="Försäkringsbolag" /><input name="deductible" placeholder="Självrisk inkl. moms" inputMode="decimal" aria-label="Självrisk" />
        <input name="labour" placeholder="Arbete exkl. moms" inputMode="decimal" aria-label="Arbete" /><input name="material" placeholder="Glas och material exkl. moms" inputMode="decimal" aria-label="Material" />
        <input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera</button>
      </form>
      {o.jobs.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th className="num">Totalt</th><th className="num">ROT</th><th>Försäkring</th><th></th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="gl-row" data-customer={j.customer}>
          <td>{j.day}</td><td>{j.customer}{j.pnr && <span className="muted small gl-pnr"> {j.pnr}</span>}</td><td className="num">{kr(j.gross)}</td><td className="num">{kr(j.rot)}</td>
          <td>{j.insurer ? <>{j.insurer}: <span className="gl-due">{kr(j.insurer_due)}</span>{j.insurer_paid_on ? <span className="good small"> betald {j.insurer_paid_on}</span> : j.late && <span className="bad gl-late"> Obetald</span>}</> : '–'}</td>
          <td>{j.open && <form action={paidAction.bind(null, id, j.id)} className="row gl-paid"><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
            <input type="hidden" name="date" value={t} /><button className="secondary">Försäkringen betald</button></form>}</td>
        </tr>)}</tbody></table>}
      {!o.jobs.length && <p className="muted">Inga glasarbeten.</p>}
    </div>
  );
}
