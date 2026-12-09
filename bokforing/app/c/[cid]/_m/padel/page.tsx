import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/padel';
import { bookAction, cardAction, courtAction, dayAction, memberAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';
const pct = (n: number) => String(n).replace('.', ',');

export default async function Padel({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const cards = o.cards.filter((c) => c.used < c.clips);
  const pending = o.members.reduce((s, m) => s + m.pending, 0);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Padelhall</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Banhyra, medlemskap och kurser är rätt att utöva idrott med 6 % moms. Butiken säljer med 25 % och kaféet med 12 %.
        Medlemskap betalas i förskott och intäktsförs månadsvis, klippkort per klipp. Beläggning per bana för innevarande månad.</p>
      <h2>Banor</h2>
      <form action={courtAction.bind(null, id)} className="row pd-court"><input name="name" placeholder="Bana" maxLength={100} required aria-label="Bana" /><input name="hours_per_week" placeholder="Öppna timmar per vecka" inputMode="numeric" required aria-label="Öppna timmar per vecka" /><button>Lägg till</button></form>
      {o.courts.length > 0 && <table className="small"><thead><tr><th>Bana</th><th className="num">Timmar/vecka</th><th className="num">Bokade {o.month}</th><th className="num">Beläggning %</th></tr></thead>
        <tbody>{o.courts.map((c) => <tr key={c.id} className="pd-court-row" data-name={c.name}><td>{c.name}</td><td className="num">{c.hours_per_week}</td><td className="num">{c.booked}</td><td className="num pd-pct">{pct(c.pct)}</td></tr>)}</tbody></table>}
      {o.courts.length > 0 && <><h2>Bokning</h2>
        <form action={bookAction.bind(null, id)} className="row pd-book">
          <select name="court_id" aria-label="Bana">{o.courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="slot" placeholder="TT:MM" required aria-label="Tid" style={{ maxWidth: '5rem' }} /><input name="player" placeholder="Spelare" maxLength={200} required aria-label="Spelare" />
          <select name="card_id" aria-label="Klippkort"><option value="">Betalas direkt</option>{cards.map((c) => <option key={c.id} value={c.id}>{c.member} ({c.clips - c.used} kvar)</option>)}</select>
          <input name="gross" placeholder="Banhyra inkl. moms" inputMode="decimal" aria-label="Banhyra" /><label className="small">Betald <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" /></label>{bank}<button>Boka</button>
        </form></>}
      {o.bookings.length > 0 && <table className="small"><tbody>{o.bookings.map((b) => <tr key={b.id} className="pd-booking-row"><td>{b.day} {b.slot}</td><td>{b.court}</td><td>{b.player}</td><td className="num">{b.card_id ? 'klippkort' : kr(b.gross)}</td></tr>)}</tbody></table>}
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row pd-day">
        <input name="course" placeholder="Kurser 6 %" inputMode="decimal" aria-label="Kurser" /><input name="shop" placeholder="Butik 25 %" inputMode="decimal" aria-label="Butik" /><input name="cafe" placeholder="Kafé 12 %" inputMode="decimal" aria-label="Kafé" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      <h2>Medlemskap</h2>
      <form action={memberAction.bind(null, id)} className="row pd-member">
        <input name="member" placeholder="Medlem" maxLength={200} required aria-label="Medlem" /><input name="start_month" placeholder="Från ÅÅÅÅ-MM" defaultValue={o.month} maxLength={7} required aria-label="Från månad" style={{ maxWidth: '7rem' }} />
        <input name="months" placeholder="Månader" inputMode="numeric" required aria-label="Månader" style={{ maxWidth: '5rem' }} /><input name="gross" placeholder="Avgift inkl. moms" inputMode="decimal" required aria-label="Avgift" />
        <label className="small">Betald <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" /></label>{bank}<button>Bokför</button>
      </form>
      {pending > 0 && <form action={recognizeAction.bind(null, id)} className="row pd-recognize"><span className="small">{kr(pending)} kr att intäktsföra t.o.m. {o.last}</span><input type="hidden" name="month" value={o.last} /><button>Intäktsför</button></form>}
      {o.members.length > 0 && <table className="small"><thead><tr><th>Medlem</th><th>Från</th><th className="num">Månader</th><th className="num">Netto</th><th className="num">Intäktsfört</th></tr></thead>
        <tbody>{o.members.map((m) => <tr key={m.id} className="pd-member-row" data-member={m.member}><td>{m.member}</td><td>{m.start_month}</td><td className="num">{m.months}</td><td className="num">{kr(m.net)}</td><td className="num pd-recognized">{kr(m.recognized)}</td></tr>)}</tbody></table>}
      <h2>Klippkort</h2>
      <form action={cardAction.bind(null, id)} className="row pd-card">
        <input name="member" placeholder="Spelare" maxLength={200} required aria-label="Spelare" /><input name="clips" placeholder="Klipp" inputMode="numeric" required aria-label="Antal klipp" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><label className="small">Såld <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" /></label>{bank}<button>Sälj klippkort</button>
      </form>
      {o.cards.length > 0 && <table className="small"><thead><tr><th>Spelare</th><th>Såld</th><th className="num">Klipp</th><th className="num">Intäktsfört</th></tr></thead>
        <tbody>{o.cards.map((c) => <tr key={c.id} className="pd-card-row" data-member={c.member}><td>{c.member}</td><td>{c.sold_on}</td><td className="num pd-used">{c.used} / {c.clips}</td><td className="num pd-card-recognized">{kr(c.recognized)}</td></tr>)}</tbody></table>}
    </div>
  );
}
