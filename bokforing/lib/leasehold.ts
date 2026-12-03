// Förbättringsutgifter på annans fastighet (hyresgästanpassning): avskrivs i bokföringen över nyttjandeperioden,
// men aldrig längre än hyresavtalet löper (K2 punkt 10.28: förenklat 20 år, begränsat av hyrestiden).
// Skattemässigt högst 5 % per år enligt IL 19 kap 26 §. Ren logik.
export const TAX_MAX_PCT = 5;
import { monthsBetween, periodOf } from './assets';

/** Antal månader från första avskrivningsmånaden till och med hyresavtalets sista månad */
export const leaseMonths = (depStart: string, leaseEnd: string) => Math.max(0, monthsBetween(periodOf(depStart), periodOf(leaseEnd)) + 1);

/** Avskrivningstid: den planerade nyttjandeperioden, begränsad av återstående hyrestid */
export function effectiveLife(plannedMonths: number, depStart: string, leaseEnd: string): number {
  return Math.max(1, Math.min(plannedMonths, leaseMonths(depStart, leaseEnd)));
}

export type LeaseState = 'ok' | 'ends_soon' | 'ended' | 'mismatch';
/** Status: avtalet slutar snart, har slutat med kvarvarande värde, eller planen går längre än avtalet */
export function leaseState(o: { lifeMonths: number; depStart: string; leaseEnd: string; bookValue: number; today: string }): LeaseState {
  if (o.bookValue > 0 && o.leaseEnd < o.today) return 'ended';
  if (o.lifeMonths > leaseMonths(o.depStart, o.leaseEnd)) return 'mismatch';
  if (o.bookValue > 0 && monthsBetween(periodOf(o.today), periodOf(o.leaseEnd)) <= 6) return 'ends_soon';
  return 'ok';
}
