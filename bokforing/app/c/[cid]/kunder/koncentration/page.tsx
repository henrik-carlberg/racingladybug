import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { HHI_HIGH, TOP_SHARE_HIGH } from '@/lib/concentration';
import { overview } from '@/lib/services/concentration';

export const dynamic = 'force-dynamic';
const LEVEL = { high: ['⛔', 'Högt kundberoende'], medium: ['⚠️', 'Måttligt kundberoende'], low: ['✅', 'Väl spridd kundbas'] } as const;

export default async function Concentration({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const o = await overview(company.id, Number(sp.kund) || null);
  const id = company.id, sc = o.scenario;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Kundkoncentration och beroenderisk</h1>
      <p className="small">Hur stor del av omsättningen de senaste tolv månaderna som kommer från de största kunderna. HHI-indexet (summan av andelarna i kvadrat) över {HHI_HIGH.toLocaleString('sv-SE')} eller en kund över {TOP_SHARE_HIGH} % räknas som högt beroende –
        en bank eller köpare ser det som en risk. Avtal som löper ut, obetalda fordringar och kreditgränser visas per kund, och du kan se vad som händer om en kund försvinner.</p>
      <div className={`card ${o.level === 'high' ? 'warn' : ''} kc-level`} data-level={o.level}>{LEVEL[o.level][0]} <strong>{LEVEL[o.level][1]}</strong> · HHI <span className="kc-hhi">{o.hhi.toLocaleString('sv-SE')}</span> · största kunden <span className="kc-top">{o.top.toLocaleString('sv-SE')}</span> % · tre största {o.top3.toLocaleString('sv-SE')} % · fem största {o.top5.toLocaleString('sv-SE')} %</div>
      <table className="kc-rows"><thead><tr><th>Kund</th><th className="num">Omsättning</th><th className="num">Andel</th><th className="num">Ackumulerat</th><th className="num">Obetalt</th><th className="num">Kreditgräns</th><th>Avtal</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="kc-row" data-name={r.name}><td>{r.name}</td><td className="num">{kr(r.revenue)}</td><td className="num kc-share">{r.share.toLocaleString('sv-SE')} %</td><td className="num">{r.cumulative.toLocaleString('sv-SE')} %</td>
          <td className={`num ${r.overLimit ? 'neg' : ''}`}>{kr(r.receivable)}</td><td className="num">{r.creditLimit == null ? '' : kr(r.creditLimit)}</td>
          <td className="small">{r.contracts.map((c) => <div key={c.name} className={r.expiring.includes(c) ? 'warn' : ''}>{c.name}{c.end ? ` t.o.m. ${c.end}` : ' tillsvidare'} ({c.notice} mån uppsägning)</div>)}</td>
          <td><Link href={`?kund=${r.id}`} className="small">Om kunden försvinner</Link></td></tr>)}
          {!o.rows.length && <tr><td colSpan={8} className="muted">Inga fakturor de senaste tolv månaderna.</td></tr>}</tbody></table>
      <p className="small">Total omsättning {kr(o.total)} kr · obetalda kundfordringar {kr(o.exposure)} kr</p>
      {sc && <section className="card kc-scenario" data-name={sc.customer.name}>
        <h2 style={{ marginTop: 0 }}>Om {sc.customer.name} försvinner</h2>
        <ul>
          <li>Omsättningen minskar med <strong>{kr(sc.customer.revenue)}</strong> kr per år ({sc.customer.share.toLocaleString('sv-SE')} %).</li>
          <li>Täckningsbidraget som försvinner (bruttomarginal {o.marginPct.toLocaleString('sv-SE')} %): <strong className="kc-loss">{kr(sc.contribution)}</strong> kr per år. Resultatet går från {kr(o.result)} till <strong className="kc-result-after">{kr(sc.resultAfter)}</strong> kr om kostnaderna ligger kvar.</li>
          <li>Inbetalningar som uteblir: cirka {kr(sc.monthlyCash)} kr per månad inklusive moms.</li>
          {sc.receivable > 0 && <li>Obetalda fordringar på kunden: {kr(sc.receivable)} kr – följ upp betalningen.</li>}
        </ul>
      </section>}
      <p className="small"><Link href={`/c/${id}/kundrisk`}>Kundrisk och kreditkontroll</Link> · <Link href={`/c/${id}/lonsamhet`}>Kund- och produktlönsamhet</Link></p>
    </div>
  );
}
