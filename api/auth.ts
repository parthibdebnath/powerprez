import { checkSecret, publishingConfigured, preflight, withCors } from './_shared.js';

// POST /api/auth { password } → 204 if the publishing password is correct, 401 otherwise.
// Lets the app show a clear error before it starts uploading.
export async function POST(request: Request): Promise<Response> {
  const noStore = { 'cache-control': 'no-store' };
  if (!publishingConfigured()) return withCors(request, Response.json({ error: 'Publishing is not set up on this deployment.' }, { status: 503, headers: noStore }));
  let password = '';
  try { password = String(((await request.json()) as { password?: unknown }).password ?? ''); } catch { /* empty */ }
  try {
    await checkSecret(password);
    return withCors(request, new Response(null, { status: 204, headers: noStore }));
  } catch (e) {
    return withCors(request, Response.json({ error: (e as Error).message }, { status: 401, headers: noStore }));
  }
}

export const OPTIONS = preflight;
