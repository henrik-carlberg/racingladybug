import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/tailor';
import { KINDS, NOTICE_MONTHS, UNCOLLECTED_DAYS } from '@/lib/tailor';
import { collectAction, createAction, fittingAction, noticeAction, readyAction, sellAction, surplusAction } from './actions';

export const dynamic = 'force-dynamic';
const LABEL: Record<string, string> = { open: 'Pågår', ready: 'Klar att hämta', uncollected: 'Ej hämtad', noticed: 'Underrättad', sellable: 'Får säljas', collected: 'Hämtad', sold: 'Såld' };

export default async function Skradderi({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const orders = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Skrädderi och ändringssömnad</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Beställningar tas emot med förskott. Tyg som skräddaren köper in läggs i lager och kostnadsförs när plagget lämnas ut; kundens eget tyg bokas inte. Leveransen intäktsförs med 25 % moms.
        Plagg som inte hämtats på {UNCOLLECTED_DAYS} dagar markeras. Efter underrättelse till kunden får plagget säljas tidigast {NOTICE_MONTHS} månader senare – det som blir över efter priset är en skuld till kunden.</p>
      <h2>Ny beställning</h2>
      <form action={createAction.bind(null, id)} className="row tl-create">
        <select name="kind" aria-label="Typ">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="garment" placeholder="Plagg" maxLength={200} required aria-label="Plagg" />
        <input name="price" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input name="deposit" placeholder="Förskott" inputMode="decimal" aria-label="Förskott" />
        <input name="fabric" placeholder="Inköpt tyg inkl. moms" inputMode="decimal" aria-label="Inköpt tyg" /><input type="date" name="ordered_on" defaultValue={t} aria-label="Beställd" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Registrera</button>
      </form>
      {orders.length > 0 && <table><thead><tr><th>Kund</th><th>Beställd</th><th className="num">Pris</th><th className="num">Förskott</th><th className="num">Tyg</th><th>Status</th><th></th></tr></thead>
        <tbody>{orders.map((o) => <tr key={o.id} className="tl-row" data-garment={o.garment} data-status={o.status}><td>{o.customer} <span className="muted small">{o.garment} · {KINDS[o.kind]}{o.fittings ? ` · ${o.fittings} provningar` : ''}</span></td>
          <td>{o.ordered_on}</td><td className="num">{kr(o.price)}</td><td className="num">{kr(o.deposit)}</td><td className="num">{kr(o.fabric)}</td>
          <td><span className={o.status === 'uncollected' || o.status === 'sellable' ? 'bad tl-status' : 'tl-status'}>{LABEL[o.status]}</span>{o.sellableFrom && o.status === 'noticed' && <span className="muted small"> från {o.sellableFrom}</span>}</td>
          <td>{o.status === 'open' && <>{o.kind === 'measure' && <form action={fittingAction.bind(null, id, o.id)} className="row tl-fitting"><button className="secondary">Provning</button></form>}
            <form action={readyAction.bind(null, id, o.id)} className="row tl-ready"><input type="hidden" name="date" value={t} /><button className="secondary">Klar</button></form></>}
            {(o.status === 'ready' || o.status === 'uncollected' || o.status === 'noticed' || o.status === 'sellable') && <form action={collectAction.bind(null, id, o.id)} className="row tl-collect"><input type="hidden" name="date" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Hämtad och betald</button></form>}
            {(o.status === 'ready' || o.status === 'uncollected') && <form action={noticeAction.bind(null, id, o.id)} className="row tl-notice"><input type="date" name="date" defaultValue={t} aria-label="Underrättad" /><button className="secondary">Kunden underrättad</button></form>}
            {o.status === 'sellable' && <form action={sellAction.bind(null, id, o.id)} className="row tl-sell"><input name="proceeds" placeholder="Köpeskilling inkl. moms" inputMode="decimal" required aria-label="Köpeskilling" /><input type="hidden" name="date" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Sålt</button></form>}
            {o.status === 'sold' && o.surplus > 0 && !o.surplus_paid && <form action={surplusAction.bind(null, id, o.id)} className="row tl-surplus"><input type="hidden" name="date" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Betala ut {kr(o.surplus)} kr</button></form>}</td></tr>)}</tbody></table>}
    </div>
  );
}
