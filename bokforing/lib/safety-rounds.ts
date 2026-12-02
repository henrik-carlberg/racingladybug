// Skyddsronder: checklista per rond, nästa datum utifrån intervallet

export const ROUND_CHECKLIST = [
  { key: 'premises', label: 'Lokaler: golv, trappor, belysning, ordning och städning' },
  { key: 'ergonomics', label: 'Ergonomi: arbetsplatser, lyft och arbetsställningar' },
  { key: 'fire', label: 'Brand: utrymningsvägar, släckare, brandlarm och skyltning' },
  { key: 'chemicals', label: 'Kemikalier: förteckning, säkerhetsdatablad och förvaring' },
  { key: 'machines', label: 'Maskiner och verktyg: skydd, underhåll och besiktning' },
  { key: 'electric', label: 'El: sladdar, uttag och elcentraler' },
  { key: 'first_aid', label: 'Första hjälpen: förbandsmaterial, ögondusch och hjärtstartare' },
] as const;
export type RoundKey = (typeof ROUND_CHECKLIST)[number]['key'];

export const nextDue = (doneOn: string, months: number) => {
  const d = new Date(doneOn + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10);
};
