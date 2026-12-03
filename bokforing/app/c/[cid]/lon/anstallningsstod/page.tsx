import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { sql } from '@/lib/db';
import { SUPPORT_LABELS } from '@/lib/employment-support';
import { overview } from '@/lib/services/employment-support';
import { claimAction, paidAction, supportAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function EmploymentSupport({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const id = company.id;
  const [o, emps] = await Promise.all([
    overview(id),
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${id} AND active ORDER BY last_name, first_name`,
  ]);
  const thisMonth = today().slice(0, 7);
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Anställningsstöd</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Registrera Arbetsförmedlingens beslut om nystartsjobb, lönebidrag eller introduktionsjobb. Stödet räknas per månad som en procent av lönekostnaden (bruttolön och arbetsgivaravgift) i bokförda lönekörningar,
        högst på taket för lönekostnad och högst beslutets maxbelopp. När du rekvirerar en månad bokförs stödet som fordran (1680) mot intäkt (3988); när pengarna kommer regleras fordran mot banken.</p>
      <div className="row">
        <div className={`card stat ${o.todo ? 'warn' : ''}`}><div className="label">Att göra</div><div className="value es-todo">{o.todo}</div></div>
        <div className="card stat"><div className="label">Rekvirerat, ej utbetalt</div><div className="value es-unpaid">{kr(o.rows.reduce((a, r) => a + r.unpaid, 0))}</div></div>
      </div>
      {o.rows.map((s) => <section key={s.id} className="card es-support" data-name={s.name} data-kind={s.kind}>
        <h2 style={{ marginTop: 0 }}>{s.label}: {s.name}</h2>
        <p className="small">{s.from} – {s.to} · {s.percent} % av lönekostnaden{s.cost_cap ? `, tak ${kr(s.cost_cap)} kr` : ''}{s.monthly_max ? `, högst ${kr(s.monthly_max)} kr/mån` : ''}{s.decision_ref ? ` · Beslut ${s.decision_ref}` : ''}
          {s.ending && <strong className="warn es-ending"> · Löper ut om {s.left} dagar</strong>}</p>
        <table className="small"><thead><tr><th>Månad</th><th className="num">Lönekostnad</th><th className="num">Stöd</th><th>Status</th></tr></thead>
          <tbody>{s.months.map((m) => <tr key={m.month} className="es-month" data-month={m.month} data-claimed={m.claim ? '1' : '0'}>
            <td>{m.month}</td><td className="num">{kr(m.cost)}</td><td className="num es-amount">{kr(m.amount)}</td>
            <td>{m.claim ? <>Rekvirerat {m.claim.voucher_id && <Link href={`/c/${id}/verifikationer/${m.claim.voucher_id}`}>Visa</Link>}
              {m.claim.paid_on ? <span className="es-paid"> · Utbetalt {m.claim.paid_on}</span> : <form action={paidAction.bind(null, id, m.claim.id)} className="row" style={{ display: 'inline-flex' }}>
                <input type="date" name="paid_on" defaultValue={today()} aria-label="Utbetalningsdag" /><input name="account" defaultValue="1930" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Utbetalt</button></form>}</>
              : m.cost > 0 && m.amount > 0 ? <form action={claimAction.bind(null, id, s.id, m.month)}><button className="secondary">Rekvirera {kr(m.amount)} kr</button></form>
              : <span className="muted">{m.month === thisMonth ? 'Lönen är inte bokförd än' : 'Ingen bokförd lön'}</span>}</td></tr>)}
            {!s.months.length && <tr><td colSpan={4} className="muted">Beslutet har inte börjat gälla.</td></tr>}</tbody></table>
      </section>)}
      {!o.rows.length && <p className="muted">Inga beslut registrerade.</p>}
      <h2>Nytt beslut</h2>
      <form action={supportAction.bind(null, id)} className="row card">
        <label>Anställd<select name="employee_id" required>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Stöd<select name="kind">{Object.entries(SUPPORT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Beslutsnummer<input name="decision_ref" maxLength={100} /></label>
        <label>Procent av lönekostnaden<input name="percent" inputMode="decimal" required style={{ maxWidth: '6rem' }} /></label>
        <label>Tak för lönekostnad/mån (kr)<input name="cost_cap" inputMode="decimal" /></label>
        <label>Högsta stöd/mån (kr)<input name="monthly_max" inputMode="decimal" /></label>
        <label>Från<input type="date" name="period_from" required /></label>
        <label>Till<input type="date" name="period_to" required /></label>
        <div><button>Registrera beslut</button></div>
      </form>
    </div>
  );
}
