export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "Iluminar API",
      version: "0.3.0",
      description:
        "Local-first Philippine news intelligence API. Mutations require a secure database-backed session and role permission.",
    },
    paths: {
      "/api/entities": {
        get: { responses: { "200": { description: "Paginated entities" } } },
        post: { responses: { "201": { description: "Created entity" } } },
      },
      "/api/content-items": {
        get: {
          responses: { "200": { description: "Paginated content items" } },
        },
      },
      "/api/stories": {
        get: {
          responses: { "200": { description: "Paginated story clusters" } },
        },
      },
      "/api/ingestion/sources": {
        get: {
          responses: { "200": { description: "Paginated source endpoints" } },
        },
        post: {
          responses: { "201": { description: "Registered RSS/Atom feed" } },
        },
      },
      "/api/ingestion/run/{endpointId}": {
        post: { responses: { "200": { description: "Ingestion result" } } },
      },
      "/api/stories/{storyId}/correction": {
        post: {
          responses: { "201": { description: "Manual clustering correction" } },
        },
      },
      "/api/auth/login": {
        post: {
          responses: { "200": { description: "Authenticated session" } },
        },
      },
      "/api/auth/logout": {
        post: { responses: { "200": { description: "Revoked session" } } },
      },
      "/api/auth/me": {
        get: {
          responses: { "200": { description: "Current authenticated user" } },
        },
      },
      "/api/admin/users": {
        post: {
          responses: { "201": { description: "Provisioned user" } },
        },
      },
      "/api/admin/audit": {
        get: {
          responses: { "200": { description: "Paginated audit events" } },
        },
      },
      "/api/reviews": {
        post: {
          responses: { "201": { description: "Human review decision" } },
        },
      },
      "/api/disputes": {
        post: {
          responses: { "201": { description: "Submitted dispute" } },
        },
      },
      "/api/ingestion/due": {
        get: {
          responses: {
            "200": { description: "Due ingestion schedule contracts" },
          },
        },
      },
    },
  });
}
