// GET /api/status → whether publishing is configured on this deployment.
export function GET(): Response {
  return Response.json({
    publishing: !!process.env.BLOB_READ_WRITE_TOKEN,
    passwordRequired: !!process.env.PUBLISH_PASSWORD,
  });
}
