// Flerårsplan: resultaträkning och enkelt kassaflöde per år utifrån senaste årets utfall och antaganden per år

export const EMPLOYER_FEE = 0.3142, TAX = 0.206;
export interface Base { revenue: number; goods: number; personnel: number; other: number; depreciation: number; employees: number }
export interface YearAssumption { growth: number; grossMargin: number; employees: number; monthlySalary: number; otherGrowth: number; investment: number; depYears: number }

export function project(base: Base, years: YearAssumption[]) {
  let revenue = base.revenue, other = base.other;
  const dep = base.depreciation;
  const newDep: { amount: number; until: number }[] = [];
  return years.map((a, i) => {
    revenue = Math.round(revenue * (1 + a.growth / 100));
    const goods = Math.round(revenue * (1 - a.grossMargin / 100));
    const personnel = Math.round(a.employees * a.monthlySalary * 12 * (1 + EMPLOYER_FEE));
    other = Math.round(other * (1 + a.otherGrowth / 100));
    if (a.investment > 0 && a.depYears > 0) newDep.push({ amount: Math.round(a.investment / a.depYears), until: i + a.depYears });
    const depreciation = dep + newDep.filter((d) => i < d.until).reduce((s, d) => s + d.amount, 0);
    const ebit = revenue - goods - personnel - other - depreciation;
    const tax = ebit > 0 ? Math.round(ebit * TAX) : 0;
    const net = ebit - tax;
    return { year: i + 1, revenue, goods, personnel, other, depreciation, ebit, margin: revenue ? Math.round((ebit / revenue) * 1000) / 10 : null, tax, net, cashFlow: net + depreciation - a.investment, investment: a.investment };
  });
}
