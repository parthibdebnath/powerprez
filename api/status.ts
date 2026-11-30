import { publishingConfigured, preflight, withCors } from './_shared.js';

// GET /api/status → whether publishing is configured on this deployment.
// Publishing always requires the server-side PUBLISH_PASSWORD; the password itself is never sent to clients.
export function GET(request: Request): Response {
  return withCors(request, Response.json({ publishing: publishingConfigured(), passwordRequired: true }, { headers: { 'cache-control': 'no-store' } }));
}

export const OPTIONS = preflight;
