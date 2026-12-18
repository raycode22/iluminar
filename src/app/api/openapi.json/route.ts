export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "Iluminar API",
      version: "0.4.0",
      description:
        "Local-first Philippine news intelligence API. Mutations require a secure database-backed session and role permission. Synthetic demonstration records are separate from persisted data.",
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
      "/api/claims/{claimId}/assessments": {
        post: {
          description:
            "Creates an evidence-linked claim assessment proposal. New assessments enter under_review and are not presented as established findings.",
          security: [{ sessionCookie: [] }],
          parameters: [
            {
              name: "claimId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: [
                    "outcome",
                    "rationale",
                    "methodologyVersionId",
                    "evidence",
                  ],
                  properties: {
                    outcome: {
                      type: "string",
                      enum: [
                        "supported",
                        "contradicted",
                        "mixed",
                        "unresolved",
                        "insufficient_evidence",
                      ],
                    },
                    rationale: {
                      type: "string",
                      minLength: 10,
                      maxLength: 3000,
                    },
                    methodologyVersionId: {
                      type: "string",
                      format: "uuid",
                    },
                    confidence: {
                      type: "integer",
                      minimum: 0,
                      maximum: 100,
                    },
                    evidence: {
                      type: "array",
                      minItems: 1,
                      maxItems: 20,
                      items: {
                        type: "object",
                        required: ["evidenceItemId", "relation", "rationale"],
                        properties: {
                          evidenceItemId: {
                            type: "string",
                            format: "uuid",
                          },
                          relation: {
                            type: "string",
                            enum: [
                              "supports",
                              "contradicts",
                              "qualifies",
                              "inconclusive",
                            ],
                          },
                          rationale: {
                            type: "string",
                            minLength: 5,
                            maxLength: 2000,
                          },
                          confidence: {
                            type: "integer",
                            minimum: 0,
                            maximum: 100,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            "201": {
              description: "Claim assessment proposal created under review",
            },
            "401": { description: "Authentication required" },
            "403": { description: "Editorial mutation permission required" },
            "404": { description: "Claim does not exist" },
            "422": { description: "Methodology or evidence record not found" },
          },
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
    components: {
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "iluminar_session",
        },
      },
    },
  });
}
