// Personalplanering: lönekostnad per månad för nuvarande personal och planerade förändringar. Belopp i öre.
export type Employee = { id: number; name: string; salary: number; end: string | null };
export type Change = { id: number; kind: 'hire' | 'leave' | 'raise'; employee_id: number | null; title: string; amount: number; month: string };
export type Rates = { pension_pct: number; vacation_pct: number; fee_pct: number };

/** Total kostnad för en månadslön: semester ovanpå lönen, arbetsgivaravgift på lön och semester, pension på lönen */
export function costOf(salary: number, r: Rates) {
  const vacation = Math.round(salary * r.vacation_pct / 100);
  const fees = Math.round((salary + vacation) * r.fee_pct / 100);
  const pension = Math.round(salary * r.pension_pct / 100);
  return { salary, vacation, fees, pension, total: salary + vacation + fees + pension };
}

/** Månadslön per anställd och månad (ÅÅÅÅ-MM) med planen tillämpad */
export function salaries(months: string[], staff: Employee[], plan: Change[]) {
  return months.map((m) => {
    const rows: { key: string; name: string; salary: number; planned: boolean }[] = [];
    for (const e of staff) {
      if (e.end && e.end.slice(0, 7) < m) continue;
      const leave = plan.find((p) => p.kind === 'leave' && p.employee_id === e.id && p.month <= m);
      if (leave) continue;
      const raise = plan.filter((p) => p.kind === 'raise' && p.employee_id === e.id && p.month <= m).reduce((s, p) => s + p.amount, 0);
      rows.push({ key: `e${e.id}`, name: e.name, salary: e.salary + raise, planned: raise > 0 });
    }
    for (const p of plan.filter((x) => x.kind === 'hire' && x.month <= m)) {
      const raise = plan.filter((x) => x.kind === 'raise' && x.employee_id == null && x.title === p.title && x.month <= m).reduce((s, x) => s + x.amount, 0);
      rows.push({ key: `h${p.id}`, name: p.title || 'Nyanställning', salary: p.amount + raise, planned: true });
    }
    return { month: m, rows, headcount: rows.length, salary: rows.reduce((s, r) => s + r.salary, 0) };
  });
}

export function monthly(months: string[], staff: Employee[], plan: Change[], r: Rates) {
  const base = salaries(months, staff, []), withPlan = salaries(months, staff, plan);
  return withPlan.map((m, i) => {
    const c = costOf(m.salary, r), b = costOf(base[i].salary, r);
    return { month: m.month, headcount: m.headcount, baseHeadcount: base[i].headcount, ...c, baseTotal: b.total, delta: c.total - b.total };
  });
}
