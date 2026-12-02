import { notFound } from 'next/navigation';
import { publicSurvey } from '@/lib/services/nps';
import { answerAction } from './actions';

export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = { score: 'Välj ett betyg mellan 0 och 10.', taken: 'Enkäten är redan besvarad eller har gått ut.', rate: 'För många försök – vänta en stund och försök igen.', fail: 'Något gick fel – försök igen.' };

export default async function Survey({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const s = await publicSurvey(token);
  if (!s) notFound();
  return (
    <main style={{ maxWidth: 560, margin: '2rem auto', padding: '0 1rem' }}>
      <h1>{s.company}</h1>
      {sp.tack || s.answered ? <p className="nps-thanks">Tack för ditt svar!</p> : s.expired ? <p className="nps-expired">Enkäten har gått ut.</p> : <form action={answerAction.bind(null, token)} className="stack">
        {sp.error && <p className="flash error">{ERRORS[sp.error] ?? ERRORS.fail}</p>}
        <p><strong>{s.question}</strong></p>
        <div className="row nps-scale" style={{ gap: '.25rem', flexWrap: 'wrap' }}>{Array.from({ length: 11 }, (_, i) => <label key={i} style={{ textAlign: 'center' }}><input type="radio" name="score" value={i} required /><div>{i}</div></label>)}</div>
        <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>Inte alls troligt</span><span>Mycket troligt</span></div>
        <label>Vill du berätta varför?<textarea name="comment" rows={4} maxLength={2000} /></label>
        <div><button>Skicka</button></div>
      </form>}
    </main>
  );
}
