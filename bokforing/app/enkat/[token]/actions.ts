'use server';
import { redirect } from 'next/navigation';
import { answer } from '@/lib/services/nps';
import { clientIp, limit, LIMITS } from '@/lib/server/ratelimit';

export async function answerAction(token: string, fd: FormData) {
  let err = '';
  try {
    await limit(`nps:${token}:${await clientIp()}`, LIMITS.publicAction.max, LIMITS.publicAction.window);
    await answer(token, Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')));
  } catch (e) { err = e instanceof Error ? e.message : 'Något gick fel'; }
  redirect(`/enkat/${encodeURIComponent(token)}?${err ? `error=${encodeURIComponent(err)}` : 'tack=1'}`);
}
