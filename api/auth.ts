import { checkSecret, publishingConfigured } from './_shared.js';

// POST /api/auth { password } → 204 if the publishing password is correct, 401 otherwise.
// Lets the app show a clear error before it starts uploading.
export async function POST(request: Request): Promise<Response> {
  if (!publishingConfigured()) return Response.json({ error: 'Publishing is not set up on this deployment.' }, { status: 503 });
  let password = '';
  try { password = String(((await request.json()) as { password?: unknown }).password ?? ''); } catch { /* empty */ }
  try {
    await checkSecret(password);
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 401, headers: { 'cache-control': 'no-store' } });
  }
}
