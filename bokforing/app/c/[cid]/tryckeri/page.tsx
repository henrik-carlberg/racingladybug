import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/print-shop';
import { SPOILAGE_WARN_PCT } from '@/lib/print-shop';
import { confirmAction, deliverAction, printAction, quoteAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Tryckeri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Tryckeri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ett jobb går från offert till orderbekräftelse, tryck och leverans. Papper som går åt flyttas från lagret till pågående arbete vid tryck och kostnadsförs vid leverans;
        makulatur kostnadsförs direkt och över {SPOILAGE_WARN_PCT} % markeras. Böcker och tidskrifter har 6 % moms, övriga trycksaker 25 %.</p>
      <div className="row small"><span>Pågående arbete (papper) <b className="pr-wip">{kr(o.wip)}</b> kr</span></div>
      <form action={quoteAction.bind(null, id)} className="row pr-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="title" placeholder="Jobb, t.ex. 500 broschyrer" maxLength={200} required aria-label="Jobb" />
        <select name="kind" aria-label="Typ"><option value="print">Trycksak (25 %)</option><option value="books">Bok eller tidskrift (6 %)</option></select>
        <input name="quote" placeholder="Offertpris exkl. moms (kr)" inputMode="decimal" required aria-label="Offertpris" />
        <input type="date" name="quoted_on" defaultValue={t} aria-label="Offertdatum" />
        <button>Registrera offert</button>
      </form>
      <table className="small"><thead><tr><th>Offert</th><th>Kund</th><th>Jobb</th><th>Moms</th><th className="num">Pris exkl. moms</th><th className="num">Papper</th><th>Makulatur</th><th></th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="pr-job" data-title={j.title}><td>{j.quoted_on}</td><td>{j.customer}</td><td>{j.title}</td><td>{j.rate} %</td><td className="num">{kr(j.quote)}</td>
          <td className="num">{j.printed_on ? kr(j.paper_cost) : ''}</td><td>{j.printed_on && <span className={j.spoilageWarn ? 'bad pr-spoilwarn' : ''}>{String(j.spoilagePct).replace('.', ',')} %</span>}</td>
          <td>{j.delivered_on ? <span className="good">Levererat {j.delivered_on}</span> : !j.confirmed_on ? <form action={confirmAction.bind(null, id, j.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Orderbekräfta</button></form>
            : !j.printed_on ? <form action={printAction.bind(null, id, j.id)} className="row pr-print">
              <input name="paper_cost" placeholder="Papper (kr)" inputMode="decimal" required aria-label="Papperskostnad" style={{ maxWidth: '7rem' }} />
              <input name="spoilage" placeholder="Makulatur (kr)" inputMode="decimal" aria-label="Makulatur" style={{ maxWidth: '7rem' }} />
              <input type="hidden" name="date" value={t} /><button className="secondary">Tryckt</button></form>
            : <form action={deliverAction.bind(null, id, j.id)}><input type="hidden" name="date" value={t} /><button>Leverera och fakturera</button></form>}</td></tr>)}
          {!o.jobs.length && <tr><td colSpan={8} className="muted">Inga jobb.</td></tr>}</tbody></table>
    </div>
  );
}
