// Tävlingar och priser (ren logik). Belopp i öre.
// En tävling där vinnaren avgörs av slumpen är ett lotteri (spellagen). Kräver deltagandet köp eller insats behövs licens –
// annars är ett kostnadsfritt lotteri i marknadsföring tillåtet. Avgör skicklighet är det en tävling.
// Priser och vinster i tävlingar är skattepliktiga för vinnaren. Till anställda är priset lön/förmån. Till andra fysiska personer
// redovisas priser på minst 1 000 kr under året i arbetsgivardeklarationen (utan arbetsgivaravgifter).
export type Audience = 'customers' | 'employees' | 'public';
export const AUDIENCE_LABELS: Record<Audience, string> = { customers: 'Kunder', employees: 'Anställda', public: 'Allmänheten' };
export const REPORT_LIMIT = 100000;
export const ACCOUNTS = { marketing: 5900, staff: 7690 } as const;

export type LotteryStatus = 'contest' | 'free_lottery' | 'license';
export const LOTTERY_LABELS: Record<LotteryStatus, string> = {
  contest: 'Tävling – skicklighet avgör',
  free_lottery: 'Kostnadsfritt lotteri – tillåtet i marknadsföring',
  license: 'Lotteri med köpkrav – kräver licens från Spelinspektionen',
};
export function lotteryStatus(c: { skill: boolean; purchaseRequired: boolean }): LotteryStatus {
  if (c.skill) return 'contest';
  return c.purchaseRequired ? 'license' : 'free_lottery';
}

/** Ska priset redovisas? Anställda alltid (förmån), övriga när årets priser till samma person når 1 000 kr */
export function mustReport(o: { employee: boolean; yearTotal: number }) {
  return o.employee || o.yearTotal >= REPORT_LIMIT;
}

/** Kostnadskonto för priset */
export const costAccount = (employee: boolean) => (employee ? ACCOUNTS.staff : ACCOUNTS.marketing);
