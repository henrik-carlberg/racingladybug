import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/salon';
import { chairAction, countAction, dayAction, fTaxAction, invoiceAction, noShowAction, purchaseAction, tipsAction } from './actions';

export const dynamic = 'force-dynamic';
/** Personnummer (enskild firma) visas maskerat; organisationsnummer har tredje siffran 2 eller högre */
const showId = (s: string) => (s[2] < '2' ? `${s.slice(0, 6)}-XXXX` : s);
const F_TAX: Record<string, string> = { ok: 'Kontrollerad', missing: 'Ej kontrollerad', recheck: 'Kontrollera igen' };

export default async function Salon({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Frisör och skönhetssalong</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Behandlingar och produkter säljs med 25 % moms. Dricks via kort är lön till personalen och samlas på en skuld tills den betalas ut med lönen.
        Avgift för uteblivet besök är betalning för den bokade tjänsten och bokförs med 25 % moms. Stolhyra till frisörer med egen firma faktureras med 25 % moms och kräver kontrollerad F-skatt.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row sl-day">
        <input name="services" placeholder="Behandlingar inkl. moms" inputMode="decimal" aria-label="Behandlingar" /><input name="products" placeholder="Produkter inkl. moms" inputMode="decimal" aria-label="Produkter" />
        <input name="tips" placeholder="Dricks via kort" inputMode="decimal" aria-label="Dricks" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      {o.days.length > 0 && <table><thead><tr><th>Datum</th><th className="num">Behandlingar</th><th className="num">Produkter</th><th className="num">Dricks</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id} className="sl-day-row"><td>{d.day}</td><td className="num">{kr(d.services)}</td><td className="num">{kr(d.products)}</td><td className="num">{kr(d.tips)}</td></tr>)}</tbody></table>}
      <h2>Dricks till lön</h2>
      <p className="small">Ej utbetald dricks: <strong className="sl-tips">{kr(o.tips)} kr</strong>. Bokför när dricksen betalas ut med lönen – lönekörningen redovisar den som lön med skatt och arbetsgivaravgifter.</p>
      {o.tips > 0 && <form action={tipsAction.bind(null, id)} className="row sl-tips-form"><input name="month" defaultValue={o.last} maxLength={7} aria-label="Lönemånad" style={{ maxWidth: '6rem' }} />
        <input name="amount" defaultValue={(o.tips / 100).toFixed(2).replace('.', ',')} inputMode="decimal" aria-label="Belopp" /><button>Flytta till lönen</button></form>}
      {o.tipMonths.length > 0 && <p className="small muted">{o.tipMonths.map((m) => `${m.month}: ${kr(m.amount)} kr`).join(' · ')}</p>}
      <h2>Uteblivet besök</h2>
      <form action={noShowAction.bind(null, id)} className="row sl-noshow">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="amount" placeholder="Avgift" inputMode="decimal" required aria-label="Avgift" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      <h2>Produktlager</h2>
      <form action={purchaseAction.bind(null, id)} className="row sl-purchase">
        <input name="supplier" placeholder="Leverantör" maxLength={200} required aria-label="Leverantör" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför inköp</button>
      </form>
      <form action={countAction.bind(null, id)} className="row sl-count">
        <input name="counted" placeholder="Räknat lagervärde" inputMode="decimal" aria-label="Räknat lagervärde" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför inventering</button>
        <span className="small muted">Bokfört lager: <span className="sl-stock">{kr(o.stock)}</span> kr</span>
      </form>
      <h2>Stolhyra</h2>
      <form action={chairAction.bind(null, id)} className="row sl-chair">
        <input name="tenant" placeholder="Hyresgäst" maxLength={200} required aria-label="Hyresgäst" /><input name="orgnr" placeholder="Org.nr eller personnummer" maxLength={20} required aria-label="Organisationsnummer" />
        <input name="net" placeholder="Hyra per månad exkl. moms" inputMode="decimal" required aria-label="Hyra per månad" /><label className="small">Från <input type="date" name="start_on" defaultValue={t} aria-label="Från" /></label>
        <label className="small"><input type="checkbox" name="f_tax" /> F-skatt kontrollerad</label><button>Lägg till</button>
      </form>
      {o.chairs.length > 0 && <table><thead><tr><th>Hyresgäst</th><th className="num">Hyra</th><th>F-skatt</th><th>{o.last}</th></tr></thead>
        <tbody>{o.chairs.map((c) => <tr key={c.id} className="sl-chair-row" data-tenant={c.tenant} data-ftax={c.fTax}><td>{c.tenant} <span className="muted small">{showId(c.orgnr)}</span></td><td className="num">{kr(c.net)}</td>
          <td>{F_TAX[c.fTax]}{c.fTax !== 'ok' && <form action={fTaxAction.bind(null, id, c.id)} style={{ display: 'inline' }} className="sl-ftax"> <button className="small">Markera kontrollerad</button></form>}</td>
          <td>{c.invoicedLast ? 'Fakturerad' : <form action={invoiceAction.bind(null, id, c.id)} className="sl-invoice"><input type="hidden" name="period" value={o.last} /><button className="small">Fakturera</button></form>}</td></tr>)}</tbody></table>}
      {o.noShows.length > 0 && <p className="small muted">Senaste uteblivna besök: {o.noShows.slice(0, 5).map((n) => `${n.day} ${n.customer} ${kr(n.amount)} kr`).join(' · ')}</p>}
    </div>
  );
}
