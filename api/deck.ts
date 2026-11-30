import { head } from '@vercel/blob';
import { ID_RE } from './_shared.js';

// GET /api/deck?id=<publishedId> → the published deck JSON (edge-cached briefly).
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return Response.json({ error: 'Not found' }, { status: 404, headers: { 'access-control-allow-origin': '*' } });
  try {
    const meta = await head(`decks/${id}/deck.json`);
    const res = await fetch(`${meta.url}?v=${meta.uploadedAt.getTime()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('missing');
    return new Response(res.body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=600',
        'access-control-allow-origin': '*',
      },
    });
  } catch {
    return Response.json({ error: 'Not found' }, { status: 404, headers: { 'access-control-allow-origin': '*' } });
  }
}
