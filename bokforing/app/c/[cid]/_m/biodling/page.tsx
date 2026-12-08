import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/apiary';
import { COSTS } from '@/lib/apiary';
import { costAction, harvestAction, hiveAction, saleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Biodling({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const kg = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Biodling och gårdsbutik</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Honung säljs med 12 % moms, bivaxljus och pollineringstjänster med 25 %. Bisamhällen och drottningar köps med 25 %, sockerfoder med 12 % och varroabehandling med 25 %.
        Kostnaden per samhälle i år fördelar gemensamma kostnader lika. Samhällen utan varroabehandling det senaste året markeras.</p>
      <form action={hiveAction.bind(null, id)} className="row bee-hive"><input name="name" placeholder="Nytt samhälle" maxLength={100} required aria-label="Samhälle" /><button className="secondary">Lägg till samhälle</button></form>
      {o.hives.length > 0 && <>
        <h2>Samhällen {o.year}</h2>
        <table><thead><tr><th>Samhälle</th><th className="num">Skörd kg</th><th className="num">Kostnad</th><th className="num">Kr/kg</th><th>Varroa</th></tr></thead>
          <tbody>{o.hives.map((h) => <tr key={h.id} className="bee-row" data-hive={h.name}><td>{h.name}</td><td className="num bee-kg">{kg(h.kg)}</td><td className="num bee-cost">{kr(h.total)}</td>
            <td className="num bee-perkg">{h.perKg == null ? '–' : kr(h.perKg)}</td><td>{h.untreated ? <span className="bad bee-untreated">Ej behandlad</span> : <span className="small">{h.treated}</span>}</td></tr>)}</tbody></table>
        {o.shared > 0 && <p className="small">Gemensamma kostnader i år: <span className="bee-shared">{kr(o.shared)}</span> kr.</p>}
        <div className="row" style={{ alignItems: 'flex-start', gap: '2rem' }}>
          <div><h3>Skörd</h3><form action={harvestAction.bind(null, id)} className="row bee-harvest">
            <select name="hive_id" aria-label="Samhälle">{o.hives.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
            <input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Registrera skörd</button></form></div>
          <div><h3>Kostnad</h3><form action={costAction.bind(null, id)} className="row bee-cost-form">
            <select name="hive_id" aria-label="Samhälle"><option value="">Gemensam</option>{o.hives.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
            <select name="kind" aria-label="Typ">{Object.entries(COSTS).map(([k, [l, r]]) => <option key={k} value={k}>{l} ({r} %)</option>)}</select>
            <input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Bokför kostnad</button></form></div>
        </div>
      </>}
      <h2>Försäljning</h2>
      <form action={saleAction.bind(null, id)} className="row bee-sale">
        <input name="honey" placeholder="Honung inkl. moms" inputMode="decimal" aria-label="Honung" /><input name="candles" placeholder="Ljus inkl. moms" inputMode="decimal" aria-label="Ljus" />
        <input name="pollination" placeholder="Pollinering inkl. moms" inputMode="decimal" aria-label="Pollinering" /><input name="customer" placeholder="Kund (krävs för pollinering)" maxLength={200} aria-label="Kund" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför försäljning</button>
      </form>
      {o.sales.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th className="num">Honung</th><th className="num">Ljus</th><th className="num">Pollinering</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.customer ?? ''}</td><td className="num">{kr(s.honey)}</td><td className="num">{kr(s.candles)}</td><td className="num">{kr(s.pollination)}</td></tr>)}</tbody></table>}
    </div>
  );
}
