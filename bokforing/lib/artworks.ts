// Konst i verksamheten. Värdeminskningsavdrag görs inte för konstverk och andra tillgångar som kan antas ha bestående värde
// (IL 18 kap 3 §) – lagen har ingen beloppsgräns; bedömningen görs i varje enskilt fall. Dekorativa föremål utan bestående värde
// behandlas som inventarier: direktavdrag under ett halvt prisbasbelopp (IL 18 kap 4 §), annars avskrivning. Ren logik, öre.
import { halfPriceBase } from './small-assets';

export type Treatment = 'expense' | 'depreciate' | 'asset';
export const TREATMENT_LABELS: Record<Treatment, string> = { expense: 'Direktavdrag (inventarie av mindre värde)', depreciate: 'Inventarie som skrivs av', asset: 'Konst med bestående värde – ingen avskrivning' };
export const ACCOUNTS: Record<Treatment, number> = { expense: 5410, depreciate: 1220, asset: 1290 };

export function classifyArt(o: { cost: number; lasting: boolean; year: number }): { treatment: Treatment; half: number; reason: string } {
  const half = halfPriceBase(o.year);
  if (o.lasting) return { treatment: 'asset', half, reason: 'Kan antas ha bestående värde: bokförs som tillgång utan värdeminskningsavdrag' };
  if (o.cost < half) return { treatment: 'expense', half, reason: `Utan bestående värde och under ett halvt prisbasbelopp (${half / 100} kr): direktavdrag` };
  return { treatment: 'depreciate', half, reason: 'Utan bestående värde men över ett halvt prisbasbelopp: inventarie som skrivs av' };
}
