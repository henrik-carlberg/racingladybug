import { translator } from '@/lib/ui-i18n';
import { uiLang } from '@/lib/server/lang';
import Link from 'next/link';
import { sql } from '@/lib/db';
import { requireCompany } from '@/lib/server/auth';
import { kr, today } from '@/lib/format';
import { Flash, type SP } from '@/components/ui';
import { getSetup } from '@/lib/services/setup';
import { companyDeadlines } from '@/lib/services/deadlines';
import { companyTodos } from '@/lib/services/todo';
import { overview as kpiTargetOverview } from '@/lib/services/kpi-targets';
import { enabledModules } from '@/lib/modules/enabled';
import { Icon } from '@/components/Icon';
import { buildNav, createActions, type NavItem } from '@/lib/nav';
import { canView, type Permission } from '@/lib/permissions';
import { usageScores } from '@/lib/services/usage';
import { patternSuggestions } from '@/lib/services/patterns';
import { dismiss } from './suggestion-actions';
import { FREQUENT, TOP, rankByUsage } from '@/lib/usage';

export const dynamic = 'force-dynamic';

export default async function Dashboard({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const ctx = await requireCompany(cid);
  const { company } = ctx;
  const L = translator(await uiLang());
  const id = company.id;
  const setup = await getSetup(id, ctx.user.id);
  const upcoming = (await companyDeadlines(id)).filter((d) => d.status !== 'done').slice(0, 3);
  const modules = await enabledModules(id);
  const todos = await companyTodos(id, { modules: modules.map((m) => m.id), owner: ctx.role === 'owner', userId: ctx.user.id, ledger: ctx.can('ledger'), payroll: ctx.can('payroll') });
  const t = today();
  // Siffrorna visas bara för den som får se dem (samma behörigheter som sidorna de leder till)
  const see = (p: Permission) => canView(ctx.role, ctx.permissions, p);
  const ledger = see('ledger');
  const seeAr = see('invoicing');
  const seeAp = see('purchasing') || see('attest') || see('payments');
  const [bank] = !ledger ? [{ v: 0 }] : await sql<{ v: number }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0)::bigint AS v FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${id} AND l.account_number BETWEEN 1910 AND 1949`;
  const [ar] = !seeAr ? [{ n: 0, v: 0, overdue: 0 }] : await sql<{ n: number; v: number; overdue: number }[]>`
    SELECT count(*)::int AS n, COALESCE(SUM(total - paid_amount), 0)::bigint AS v,
           COALESCE(SUM(total - paid_amount) FILTER (WHERE due_date < ${t}), 0)::bigint AS overdue
    FROM invoices WHERE company_id = ${id} AND status = 'booked'`;
  const [ap] = !seeAp ? [{ n: 0, v: 0, unapproved: 0 }] : await sql<{ n: number; v: number; unapproved: number }[]>`
    SELECT count(*)::int AS n, COALESCE(SUM(total - paid_amount), 0)::bigint AS v, count(*) FILTER (WHERE status = 'booked')::int AS unapproved
    FROM supplier_invoices WHERE company_id = ${id} AND status IN ('booked','approved')`;
  const [res] = !ledger ? [{ v: 0 }] : await sql<{ v: number }[]>`
    SELECT COALESCE(SUM(l.credit - l.debit), 0)::bigint AS v FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    JOIN fiscal_years f ON f.id = v.fiscal_year_id
    WHERE v.company_id = ${id} AND l.account_number >= 3000 AND l.account_number < 8999 AND ${t}::date BETWEEN f.start_date AND f.end_date`;
  const recent = !ledger ? [] : await sql<{ id: number; series: string; number: number; date: string; description: string }[]>`
    SELECT id, series, number, to_char(date,'YYYY-MM-DD') AS date, description FROM vouchers
    WHERE company_id = ${id} ORDER BY created_at DESC LIMIT 8`;
  const b = `/c/${id}`;
  const hour = Number(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: 'numeric' }).format(new Date()));
  const hi = hour < 10 ? L('God morgon') : hour < 18 ? L('Hej') : L('God kväll');
  const first = ctx.user.name.split(' ')[0];
  const urgentTodos = todos.filter((x) => x.level !== 'info');
  const targets = ctx.can('ledger') && (await sql`SELECT 1 FROM kpi_targets WHERE company_id = ${id} LIMIT 1`).length ? (await kpiTargetOverview(id)).rows : [];
  const allTiles: [string, string, string, string, Permission?][] = [
    ['receipt', L('Kvitto eller utlägg'), L('Fota kvittot – appen läser av och bokför'), `${b}/kvitto`],
    ['invoice', L('Skicka faktura'), L('Fakturera en kund på en minut'), `${b}/fakturor/ny`, 'invoicing'],
    ['inbox', L('Leverantörsfaktura'), L('Registrera, attestera och betala'), `${b}/leverantorsfakturor/ny`, 'purchasing'],
    ['bank', L('Stäm av banken'), L('Bokför det som hänt på kontot'), `${b}/bank/avstamning`, 'ledger'],
    ['clock', L('Rapportera tid'), L('Per uppdrag och aktivitet'), `${b}/tid`],
    ['wallet', L('Kör lön'), L('Lönespecar, utbetalning och AGI'), `${b}/lon`, 'payroll'],
    ['calendar', L('Deadlines'), L('Moms, AGI och bokslut'), `${b}/deadlines`],
    ['sparkles', L('Fråga assistenten'), L('”Hur gick förra månaden?”'), `${b}/assistent`],
  ];
  const tiles = allTiles.filter(([, , , , perm]) => !perm || see(perm));
  // Det användaren gör oftast: åtgärder (Skapa) går före sidor med samma adress
  const nav = buildNav({ base: b, see, t: L, modules });
  const known = new Map<string, NavItem>();
  for (const x of [...createActions(b, see, L), ...nav.top, ...nav.sections.flatMap((s) => s.items)]) if (!known.has(x.href) && x.href !== b) known.set(x.href, x);
  const usage = await usageScores(ctx.user.id, id).catch(() => ({} as Record<string, number>));
  const score = (href: string) => usage[href.slice(b.length)] ?? 0;
  const frequent = rankByUsage([...known.values()], (x) => score(x.href)).filter((x) => score(x.href) >= FREQUENT).slice(0, 6);
  const topAction = frequent[0] && score(frequent[0].href) >= TOP ? frequent[0] : null;
  const rankedTiles = rankByUsage(tiles, ([, , , href]) => score(href));
  const suggestions = ctx.role === 'auditor' ? [] : await patternSuggestions(id, { can: ctx.can }).catch(() => []);
  return (
    <>
      <div className="hello">
        <h1>{hi}, {first}!</h1>
        <div className="muted">{company.name} · {urgentTodos.length ? `${urgentTodos.reduce((n, x) => n + x.count, 0)} ${L('saker väntar på dig')}` : L('Inget brådskande just nu')}</div>
      </div>
      {topAction && (
        <Link href={topAction.href} className="top-action">
          <span className="tile-icon"><Icon name="sparkles" size={20} /></span>
          <span><span className="small muted">{L('Det du gör oftast')}</span><b>{topAction.label}</b></span>
          <span className="go">{L('Öppna')} <Icon name="arrow" size={14} /></span>
        </Link>
      )}
      <Flash searchParams={searchParams} />
      {!setup.complete && (
        <div className="card" style={{ borderColor: 'var(--accent)', background: 'var(--accent-soft)' }}>
          <div className="header" style={{ margin: 0 }}>
            <div><b>{L("Kom igång")}</b> – {setup.done} av {setup.total} steg klara. Nästa: {setup.steps.find((x) => !x.done && !x.skipped)?.title}</div>
            <Link className="btn" href={`/c/${id}/kom-igang`}>{L("Fortsätt")}</Link>
          </div>
        </div>
      )}
      {suggestions.length > 0 && (
        <section className="card suggestions">
          <h2 style={{ marginTop: 0 }}>{L('Förslag')}</h2>
          {suggestions.map((x) => (
            <div key={x.key} className="suggestion">
              <span className="tile-icon"><Icon name={x.icon} size={18} /></span>
              <div><b>{x.title}</b><div className="small muted">{x.text}</div></div>
              <div className="suggestion-actions">
                <Link className="btn" href={x.href}>{x.action}</Link>
                <form action={dismiss.bind(null, id, x.key)}><button className="link small">{L('Inte nu')}</button></form>
              </div>
            </div>
          ))}
        </section>
      )}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>{L("Att göra")}</h2>
          {todos.length ? (
            <div className="todo-list">
              {todos.map((x) => (
                <Link key={x.key} href={x.href} className={`todo ${x.level}`}>
                  <span className="dot" aria-hidden="true" />
                  <span><span className="count">{x.count}</span> {L(x.title)}</span>
                  <span className="go">{L("Öppna")} <Icon name="arrow" size={14} /></span>
                </Link>
              ))}
            </div>
          ) : <div className="all-done"><Icon name="check" /> {L('Allt är klart – inget väntar på dig.')}</div>}
        </section>
        <section className="card">
          <div className="header" style={{ marginBottom: '.5rem' }}><h2 style={{ margin: 0 }}>{L("Nästa deadlines")}</h2><Link href={`/c/${id}/deadlines`} className="small">{L("Visa alla")}</Link></div>
          {upcoming.length ? (
            <div className="todo-list">
              {upcoming.map((d) => (
                <Link key={d.key} href={d.href} className={`todo ${d.status === 'overdue' ? 'danger' : ''}`}>
                  <span className="dot" aria-hidden="true" />
                  <span><b style={{ fontVariantNumeric: 'tabular-nums' }}>{d.due}</b> {d.title} {d.status === 'overdue' && <span className="badge danger">{L("Försenad")}</span>}</span>
                  <span className="go"><Icon name="arrow" size={14} /></span>
                </Link>
              ))}
            </div>
          ) : <div className="all-done"><Icon name="check" /> {L('Inga deadlines de närmaste veckorna.')}</div>}
        </section>
      </div>

      {frequent.length > 1 && (
        <>
          <h2>{L('Ofta använda')}</h2>
          <div className="chips">
            {frequent.map((x) => <Link key={x.href} href={x.href} className="chip" title={x.hint}>{x.label}</Link>)}
          </div>
        </>
      )}

      <h2>{L("Vad vill du göra?")}</h2>
      <div className="tiles">
        {rankedTiles.map(([icon, title, sub, href]) => (
          <Link key={href} href={href} className="tile">
            <span className="tile-icon"><Icon name={icon} size={20} /></span>
            <span><b>{title}</b><span>{sub}</span></span>
          </Link>
        ))}
      </div>

      {(ledger || seeAr || seeAp) && <><h2>{L('Läget just nu')}</h2>
      <div className="grid">
        {ledger && <div className="card stat"><div className="label">{L("Bank och kassa")}</div><div className="value">{kr(bank.v)}</div></div>}
        {ledger && <div className="card stat"><div className="label">{L("Resultat i år")}</div><div className="value" style={res.v < 0 ? { color: 'var(--danger)' } : undefined}>{kr(res.v)}</div></div>}
        {seeAr && <Link className="card stat" href={`${b}/fakturor`} style={{ color: 'var(--text)' }}>
          <div className="label">{L('Kunder ska betala')} ({ar.n})</div>
          <div className="value">{kr(ar.v)}</div>
          {ar.overdue > 0 && <div className="small" style={{ color: 'var(--danger)' }}>{L('varav förfallet')} {kr(ar.overdue)}</div>}
        </Link>}
        {seeAp && <Link className="card stat" href={`${b}/leverantorsfakturor`} style={{ color: 'var(--text)' }}>
          <div className="label">{L('Du ska betala')} ({ap.n})</div>
          <div className="value">{kr(ap.v)}</div>
          {ap.unapproved > 0 && <div className="small muted">{ap.unapproved} {L('väntar på attest')}</div>}
        </Link>}
      </div></>}
      {ledger && <p className="small"><Link href={`${b}/rapporter/panel`}>{L('Se diagram och nyckeltal')} →</Link></p>}
      {targets.length > 0 && <div className="card dash-targets"><div className="header" style={{ marginBottom: '.4rem' }}><b>{L('Mål för nyckeltal')}</b><Link href={`${b}/nyckeltal/mal`} className="small">{L('Visa alla')}</Link></div>
        <div className="row small">{targets.map((t) => <span key={t.metric} className="dash-target" data-metric={t.metric} data-light={t.lastCompleted}>
          <span aria-hidden style={{ display: 'inline-block', width: '.7rem', height: '.7rem', borderRadius: '50%', marginRight: '.3rem', background: t.lastCompleted === 'green' ? 'var(--ok, #2e7d32)' : t.lastCompleted === 'yellow' ? 'var(--warn, #b7791f)' : t.lastCompleted === 'red' ? 'var(--danger, #c62828)' : '#999' }} />
          {t.label}</span>)}</div></div>}

      {ledger && <><h2>{L("Senaste verifikationer")}</h2>
      {recent.length === 0 ? <p className="muted">{L("Inga verifikationer ännu.")}</p> : (
        <table>
          <tbody>
            {recent.map((v) => (
              <tr key={v.id}><td style={{ width: '5rem' }}><Link href={`${b}/verifikationer/${v.id}`}>{v.series}{v.number}</Link></td><td style={{ width: '7rem' }} className="muted">{v.date}</td><td>{v.description}</td></tr>
            ))}
          </tbody>
        </table>
      )}</>}
    </>
  );
}
