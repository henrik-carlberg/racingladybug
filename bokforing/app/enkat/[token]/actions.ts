'use server';
import { redirect } from 'next/navigation';
import { answer } from '@/lib/services/nps';
import { clientIp, limit, LIMITS, RateLimitError } from '@/lib/server/ratelimit';
import { ConflictError, ValidationError } from '@/lib/errors';

export async function answerAction(token: string, fd: FormData) {
  let err = '';
  try {
    await limit(`nps:${token}:${await clientIp()}`, LIMITS.publicAction.max, LIMITS.publicAction.window);
    await answer(token, Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')));
  } catch (e) {
    // Bara fasta felkoder i adressen – inga råa felmeddelanden till anonyma besökare
    err = e instanceof ValidationError ? 'score' : e instanceof ConflictError ? 'taken' : e instanceof RateLimitError ? 'rate' : 'fail';
  }
  redirect(`/enkat/${encodeURIComponent(token)}?${err ? `error=${err}` : 'tack=1'}`);
}
