import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { ID_RE, checkOwner, checkSecret, publishingConfigured, preflight, withCors } from './_shared.js';

// Issues short-lived client-upload tokens for publishing a deck.
// Paths are restricted to decks/<id>/deck.json and decks/<id>/assets/<assetId>.
const PATH_RE = /^decks\/([A-Za-z0-9]{12,32})\/(deck\.json|assets\/[A-Za-z0-9]{6,40})$/;

export async function POST(request: Request): Promise<Response> {
  let body: HandleUploadBody;
  try { body = (await request.json()) as HandleUploadBody; } catch { return withCors(request, Response.json({ error: 'Bad request' }, { status: 400 })); }
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const m = pathname.match(PATH_RE);
        if (!m || !ID_RE.test(m[1])) throw new Error('Invalid path');
        const payload = JSON.parse(clientPayload || '{}') as { editKey?: string; password?: string };
        if (!publishingConfigured()) throw new Error('Publishing is not set up on this deployment.');
        await checkSecret(payload.password);
        await checkOwner(m[1], payload.editKey || '');
        const isDeck = m[2] === 'deck.json';
        return {
          allowedContentTypes: isDeck ? ['application/json'] : ['image/*', 'video/*', 'audio/*'],
          maximumSizeInBytes: isDeck ? 20 * 1024 * 1024 : 250 * 1024 * 1024,
          addRandomSuffix: false,
          allowOverwrite: true,
          cacheControlMaxAge: isDeck ? 60 : 60 * 60 * 24 * 365,
        };
      },
    });
    return withCors(request, Response.json(json));
  } catch (e) {
    return withCors(request, Response.json({ error: (e as Error).message }, { status: 400 }));
  }
}

export const OPTIONS = preflight;
