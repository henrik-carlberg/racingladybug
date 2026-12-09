// Vilken momsruta varje intäktskonto hör till. Momspliktig försäljning (ruta 05) är alla intäktskonton 3000–3799 som inte
// står nedan – så att nya branschmoduler kommer med automatiskt. Undantagen försäljning och tjänster omsatta utomlands som
// inte hör till ruta 35–41 redovisas i ruta 42. Konton utanför momsen (skadestånd, periodiseringar, kassadifferenser) och
// konton som redovisas på annat sätt (OSS, vinstmarginalbeskattning) ingår inte i någon försäljningsruta.

/** Ruta 42: momsfri eller utomlands omsatt försäljning */
export const EXEMPT: Record<number, string> = {
  3004: 'Försäljning inom Sverige, momsfri', 3006: 'Ersättning från regionen (vård)', 3078: 'Ombudsprovision spel', 3082: 'Tandvård',
  3083: 'Frisktandvård', 3180: 'Lokalhyra utan frivillig skattskyldighet', 3216: 'Tandtekniska arbeten', 3221: 'Investeringsguld',
};
/** Särskilda rutor */
export const SPECIAL: Record<number, string> = {
  3105: '36', 3106: '35', 3153: '40', 3108: '35', 3231: '41', 3232: '41', 3233: '41', 3305: '40', 3308: '39', 3213: '07', 3234: '41', 3241: '36', 3255: '39', 3256: '40', 3265: '39', 3266: '40',
};
/** Ingen försäljningsruta */
export const OUTSIDE: Record<number, string> = {
  3109: 'OSS – redovisas i OSS-deklarationen', 3211: 'Vinstmarginalbeskattning – försäljningspris före avräkning', 3731: 'Upplupen kundbonus (periodisering)',
  3798: 'Returreserv (periodisering)', 3144: 'Ersättning för förlorad utrustning (skadestånd)', 3171: 'Skadeersättning stuguthyrning',
  3210: 'Skadeersättning biluthyrning', 3214: 'Vinstmarginalbeskattning – inköpsdel', 3215: 'Resetjänster – del utanför vinstmarginalen',
  3253: 'Upphovsrättsersättning utan moms', 3257: 'Överskjutande produktionsstöd (bidrag)', 3274: 'Skadeersättning (skadestånd utan moms)',
  3739: 'Återbäring till medlemmar', 3740: 'Öres- och kassadifferenser', 3790: 'Intäktskorrigeringar (lojalitetspoäng)', 3795: 'Förändring av upparbetade intäkter',
};

export const isRevenue = (n: number) => n >= 3000 && n <= 3799;
/** Ruta för ett intäktskonto: '05', '42', en särskild ruta, eller null (utanför) */
export function boxOf(n: number): string | null {
  if (!isRevenue(n)) return null;
  if (EXEMPT[n]) return '42';
  if (SPECIAL[n]) return SPECIAL[n];
  if (OUTSIDE[n]) return null;
  return '05';
}

/** Intäktskontona i perioden med den ruta de redovisas i – för genomgång på momsrapporten */
export function salesBreakdown(sums: Map<number, number>) {
  return [...sums].filter(([n, v]) => isRevenue(n) && v !== 0).sort((a, b) => a[0] - b[0])
    .map(([n, v]) => ({ account: n, amount: -v, box: boxOf(n), note: EXEMPT[n] ?? OUTSIDE[n] ?? null }));
}
