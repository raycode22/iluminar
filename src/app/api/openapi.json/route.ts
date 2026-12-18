export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "Iluminar API",
      version: "0.2.0",
      description:
        "Local-first Philippine news intelligence API. Editorial mutations require ILUMINAR_EDITOR_KEY.",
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
    },
  });
}
