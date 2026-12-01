// Inventering av inventarier: sammanställning och protokoll.
export type Result = 'found' | 'missing' | 'damaged';
export const RESULT: Record<Result, string> = { found: 'Finns', missing: 'Saknas', damaged: 'Skadad' };
export function summary(items: { result: Result | null; book: number }[]) {
  const by = (r: Result | null) => items.filter((i) => i.result === r);
  return { total: items.length, found: by('found').length, missing: by('missing').length, damaged: by('damaged').length, unchecked: by(null).length,
    missingBook: by('missing').reduce((a, i) => a + i.book, 0) };
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function protocolHtml(o: { company: string; date: string; items: { tag: string; name: string; location: string; result: Result | null; note: string; book: string }[] }) {
  const s = summary(o.items.map((i) => ({ result: i.result, book: 0 })));
  return `<h1>Inventeringsprotokoll – inventarier</h1><p>${esc(o.company)}, inventering ${esc(o.date)}. ${s.found} finns, ${s.missing} saknas, ${s.damaged} skadade av ${s.total} tillgångar.</p>
<table><thead><tr><th>Nr</th><th>Tillgång</th><th>Plats</th><th>Resultat</th><th>Bokfört värde</th><th>Anteckning</th></tr></thead><tbody>${o.items.map((i) => `<tr><td>${esc(i.tag)}</td><td>${esc(i.name)}</td><td>${esc(i.location)}</td><td>${i.result ? RESULT[i.result] : 'Ej kontrollerad'}</td><td>${esc(i.book)}</td><td>${esc(i.note)}</td></tr>`).join('')}</tbody></table>
<p>Saknade tillgångar utrangeras i anläggningsregistret efter beslut.</p>`;
}
