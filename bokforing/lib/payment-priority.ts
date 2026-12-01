// Betalningsprioritering vid kassabrist: skatter och löner först, sedan kritiska leverantörer, förfallna och efter förfallodag. Belopp i öre.
export type Priority = 'critical' | 'normal' | 'low';
export const PRIORITY: Record<Priority, string> = { critical: 'Kritisk', normal: 'Normal', low: 'Kan vänta' };
export type Bill = { id: string; kind: 'tax' | 'salary' | 'supplier'; name: string; amount: number; due: string; priority: Priority; overdue: boolean };
const rank = (b: Bill) => (b.kind === 'tax' ? 0 : b.kind === 'salary' ? 1 : b.priority === 'critical' ? 2 : b.overdue ? 3 : b.priority === 'normal' ? 4 : 5);
export const order = (bills: Bill[]) => [...bills].sort((a, b) => rank(a) - rank(b) || a.due.localeCompare(b.due) || b.amount - a.amount);

/** Fördelar tillgängliga medel i prioritetsordning; det som inte ryms föreslås skjutas upp till nästa väntade inbetalning */
export function allocate(cash: number, bills: Bill[], nextInflow: string | null) {
  let left = cash;
  return order(bills).map((b) => {
    const pay = b.amount <= left;
    if (pay) left -= b.amount;
    return { ...b, pay, postponeTo: pay ? null : nextInflow, leftAfter: left };
  });
}
export function shortfall(o: { cash: number; inflows: number; bills: number }) { return Math.min(0, o.cash + o.inflows - o.bills); }

export function deferralText(o: { company: string; supplier: string; invoices: { number: string; amount: string; due: string }[]; proposed: string }) {
  return `Hej ${o.supplier},\n\nVi vill be om anstånd med betalningen av ${o.invoices.length > 1 ? 'följande fakturor' : 'faktura'} ${o.invoices.map((i) => `${i.number} (${i.amount} kr, förfaller ${i.due})`).join(', ')}.\n`
    + `Vi föreslår att betala senast ${o.proposed}. Hör gärna av er om det fungerar för er.\n\nMed vänliga hälsningar\n${o.company}`;
}
