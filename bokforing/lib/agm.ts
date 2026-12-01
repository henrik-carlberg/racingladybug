// Årsstämma (ABL 7 kap.): inom sex månader efter räkenskapsårets slut, kallelse tidigast sex och senast fyra veckor före,
// och årsredovisningen till Bolagsverket inom en månad efter fastställelsen (senast sju månader efter årets slut).
const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = t % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export function agmDates(fyEnd: string, meeting: string | null) {
  const agmBy = addMonths(fyEnd, 6), fileLatest = addMonths(fyEnd, 7);
  if (!meeting) return { agmBy, fileLatest, noticeFrom: null, noticeTo: null, fileBy: fileLatest };
  const fileAfter = addMonths(meeting, 1);
  return { agmBy, fileLatest, noticeFrom: addDays(meeting, -42), noticeTo: addDays(meeting, -28), fileBy: fileAfter < fileLatest ? fileAfter : fileLatest };
}

export type Step = { key: string; label: string; status: 'done' | 'todo' | 'late' | 'warn'; detail: string };
export function checklist(o: { fyEnd: string; today: string; meeting: { date: string; status: string } | null; noticeSent: string | null; dividendProposed: boolean; dividendBooked: boolean; filed: string | null }): Step[] {
  const d = agmDates(o.fyEnd, o.meeting?.date ?? null);
  const steps: Step[] = [];
  steps.push(o.meeting
    ? { key: 'meeting', label: 'Stämman är planerad', status: o.meeting.date > d.agmBy ? 'warn' : 'done', detail: `${o.meeting.date}${o.meeting.date > d.agmBy ? ` – efter sista dag ${d.agmBy}` : ''}` }
    : { key: 'meeting', label: 'Planera stämman', status: o.today > d.agmBy ? 'late' : 'todo', detail: `senast ${d.agmBy}` });
  if (o.meeting) {
    const ok = o.noticeSent && o.noticeSent >= d.noticeFrom! && o.noticeSent <= d.noticeTo!;
    steps.push(o.noticeSent
      ? { key: 'notice', label: 'Kallelsen är skickad', status: ok ? 'done' : 'warn', detail: `${o.noticeSent}${ok ? '' : ` – ska skickas ${d.noticeFrom} – ${d.noticeTo} om inte bolagsordningen säger annat`}` }
      : { key: 'notice', label: 'Skicka kallelsen', status: o.today > d.noticeTo! ? 'late' : 'todo', detail: `${d.noticeFrom} – ${d.noticeTo}` });
    steps.push({ key: 'held', label: 'Stämman är hållen och protokollet justerat', status: o.meeting.status === 'sent' ? 'done' : o.meeting.status === 'held' ? 'warn' : 'todo', detail: o.meeting.status === 'sent' ? 'protokollet är skickat för signering' : o.meeting.status === 'held' ? 'skicka protokollet för justering' : '' });
  }
  if (o.dividendProposed || o.dividendBooked) steps.push({ key: 'dividend', label: 'Beslutad utdelning bokförd', status: o.dividendBooked ? 'done' : 'todo', detail: o.dividendBooked ? '2091 → 2898' : 'bokför beslutet när stämman är hållen' });
  steps.push(o.filed
    ? { key: 'filed', label: 'Årsredovisningen är inskickad till Bolagsverket', status: o.filed > d.fileBy ? 'warn' : 'done', detail: o.filed }
    : { key: 'filed', label: 'Skicka in årsredovisningen till Bolagsverket', status: o.today > d.fileLatest ? 'late' : 'todo', detail: `senast ${d.fileBy}; förseningsavgift efter ${d.fileLatest}` });
  return steps;
}
