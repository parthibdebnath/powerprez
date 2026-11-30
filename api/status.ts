import { publishingConfigured } from './_shared.js';

// GET /api/status → whether publishing is configured on this deployment.
// Publishing always requires the server-side PUBLISH_PASSWORD; the password itself is never sent to clients.
export function GET(): Response {
  return Response.json({ publishing: publishingConfigured(), passwordRequired: true });
}
