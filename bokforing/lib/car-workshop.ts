// Bilverkstad (ren logik). Belopp i öre.
// Reservdelar som plockas till en arbetsorder flyttas från lagret till pågående arbete (1470) till anskaffningsvärdet.
// Vid utlämning faktureras arbete och delar med 25 % moms och det pågående arbetet kostnadsförs.
// Garantiarbeten faktureras tillverkaren (eller importören) i stället för kunden och blir en egen fordran.
export const ACCOUNTS = { labour: 3084, parts: 3085, vat: 2611, receivable: 1510, warranty: 1526, stock: 1460, wip: 1470, cost: 4010 } as const;

type L = { account: number; amount: number };
export const partsUseLines = (cost: number): L[] => [{ account: ACCOUNTS.wip, amount: cost }, { account: ACCOUNTS.stock, amount: -cost }];
export function deliverLines({ labour, parts, cost, warranty }: { labour: number; parts: number; cost: number; warranty: boolean }) {
  const vat = Math.round((labour + parts) * 25 / 100);
  const lines: L[] = [{ account: warranty ? ACCOUNTS.warranty : ACCOUNTS.receivable, amount: labour + parts + vat }];
  if (labour) lines.push({ account: ACCOUNTS.labour, amount: -labour });
  if (parts) lines.push({ account: ACCOUNTS.parts, amount: -parts });
  lines.push({ account: ACCOUNTS.vat, amount: -vat });
  if (cost) lines.push({ account: ACCOUNTS.cost, amount: cost }, { account: ACCOUNTS.wip, amount: -cost });
  return { vat, total: labour + parts + vat, lines };
}
export const normReg = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
export const validReg = (s: string) => /^[A-ZÅÄÖ0-9]{2,7}$/.test(s);
