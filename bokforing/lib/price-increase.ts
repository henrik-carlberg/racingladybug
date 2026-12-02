// Generell prishöjning: nytt pris och effekt på omsättningen. Belopp i öre.
export function raise(price: number, pct: number, roundKr: boolean) {
  const p = price * (1 + pct / 100);
  return roundKr ? Math.round(p / 100) * 100 : Math.round(p);
}
/** Effekt på tolv månaders omsättning: summan av nya minus gamla priser gånger volym */
export function effect(items: { price: number; volume12: number }[], pct: number, roundKr: boolean) {
  return Math.round(items.reduce((a, i) => a + (raise(i.price, pct, roundKr) - i.price) * i.volume12, 0));
}
export function notice(o: { company: string; customer: string; pct: number; date: string; message: string }) {
  return `Hej ${o.customer},\n\nFrån och med ${o.date} justerar ${o.company} sina priser med ${o.pct.toLocaleString('sv-SE')} %.${o.message ? `\n\n${o.message}` : ''}\n\nHör av dig om du har frågor.\n\nMed vänliga hälsningar\n${o.company}`;
}
