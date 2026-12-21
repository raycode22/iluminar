export async function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "Iluminar API",
      version: "0.6.0",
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
      "/api/stories/{storyId}": {
        get: {
          description:
            "Returns one story with its article memberships and publisher count.",
          responses: {
            "200": { description: "Story with member articles" },
            "404": { description: "Story not found" },
          },
        },
      },
      "/api/articles": {
        get: {
          description:
            "Returns paginated real ingested article records with source facets. Synthetic fixtures are excluded.",
          responses: {
            "200": { description: "Paginated ingested articles" },
            "400": { description: "Invalid filter or pagination parameter" },
          },
        },
      },
      "/api/articles/{articleId}": {
        get: {
          description:
            "Returns one ingested article with provenance, revisions, and duplicate decisions.",
          responses: {
            "200": { description: "Article record" },
            "404": { description: "Article not found" },
          },
        },
      },
      "/api/ingestion/runs": {
        get: {
          description:
            "Returns recent ingestion runs. Requires an authenticated content.read permission.",
          responses: {
            "200": { description: "Recent ingestion runs" },
            "401": { description: "Authentication required" },
          },
        },
      },
      "/api/ingestion/jobs/{jobId}/retry": {
        post: {
          description:
            "Re-queues an eligible failed ingestion job. Requires ingestion.run permission.",
          responses: {
            "200": { description: "Job re-queued" },
            "401": { description: "Authentication required" },
            "409": { description: "Job is not retry-eligible" },
          },
        },
      },
      "/api/ingestion/sources": {
        get: {
          responses: { "200": { description: "Paginated source endpoints" } },
        },
        "/api/source-directory": {
          get: {
            description:
              "Returns paginated source-directory entries with unreviewed CSV role suggestions and distinct application feed-verification states.",
            responses: {
              "200": { description: "Paginated Philippine source directory" },
              "400": { description: "Invalid pagination or filter parameter" },
            },
          },
        },
        "/api/source-directory/{entryId}": {
          get: {
            description:
              "Returns preserved source-directory values and feed verification history.",
            parameters: [
              {
                name: "entryId",
                in: "path",
                required: true,
                schema: { type: "string", format: "uuid" },
              },
            ],
            responses: {
              "200": { description: "Source directory record" },
              "404": { description: "Source record not found" },
            },
          },
        },
        "/api/source-directory/import": {
          post: {
            description:
              "Idempotently imports the checked-in source-directory CSV without activating endpoints or overwriting human-reviewed source records.",
            security: [{ sessionCookie: [] }],
            responses: {
              "200": {
                description:
                  "Import report with inserted, updated, skipped, and rejected counts",
              },
              "401": { description: "Authentication required" },
              "403": { description: "Source-management permission required" },
            },
          },
        },
        "/api/source-directory/{entryId}/verify-feed": {
          post: {
            description:
              "Checks robots.txt before bounded RSS/Atom verification and records an auditable attempt. Does not activate or ingest the source.",
            security: [{ sessionCookie: [] }],
            parameters: [
              {
                name: "entryId",
                in: "path",
                required: true,
                schema: { type: "string", format: "uuid" },
              },
            ],
            responses: {
              "200": { description: "Feed verification result" },
              "401": { description: "Authentication required" },
              "403": { description: "Ingestion permission required" },
              "429": { description: "Persistent source rate limit reached" },
            },
          },
          "/api/source-directory/{entryId}/roles/{roleId}": {
            patch: {
              description:
                "Records an evidence-backed human confirmation or rejection of a suggested source role. The decision, rationale, evidence references, and audit history are retained.",
              security: [{ sessionCookie: [] }],
              parameters: [
                {
                  name: "entryId",
                  in: "path",
                  required: true,
                  schema: { type: "string", format: "uuid" },
                },
                {
                  name: "roleId",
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
                        "reviewStatus",
                        "rationale",
                        "evidenceReferences",
                      ],
                      properties: {
                        reviewStatus: {
                          type: "string",
                          enum: ["reviewed", "rejected"],
                        },
                        rationale: {
                          type: "string",
                          minLength: 10,
                          maxLength: 3000,
                        },
                        evidenceReferences: {
                          type: "array",
                          minItems: 1,
                          maxItems: 10,
                          items: {
                            type: "object",
                            required: ["sourceUrl", "note"],
                            properties: {
                              sourceUrl: { type: "string", format: "uri" },
                              note: {
                                type: "string",
                                minLength: 1,
                                maxLength: 500,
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
                "200": { description: "Source role decision recorded" },
                "401": { description: "Authentication required" },
                "403": {
                  description: "Editorial mutation permission required",
                },
                "404": { description: "Source role not found" },
              },
            },
          },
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
      "/api/admin/claims/{claimId}": {
        get: {
          description:
            "Claim detail with evidence links, independence and uncertainty summaries, the latest assessment, and bounded corrections.",
          parameters: [
            {
              name: "claimId",
              in: "path",
              required: true,
              schema: { type: "string", format: "uuid" },
            },
          ],
          responses: {
            "200": { description: "Claim detail" },
            "401": { description: "Authentication required" },
            "403": { description: "Administrator or editor role required" },
            "404": { description: "Claim does not exist" },
          },
        },
      },
      "/api/admin/claims/{claimId}/assessments": {
        post: {
          description:
            "Records a claim assessment through the claims service with the session reviewer identity.",
          responses: {
            "201": { description: "Recorded claim assessment" },
            "400": { description: "Request validation failed" },
            "401": { description: "Authentication required" },
            "403": { description: "Administrator or editor role required" },
            "404": { description: "Claim does not exist" },
            "409": { description: "Claim lifecycle conflict" },
            "422": { description: "Methodology or evidence record not found" },
          },
        },
      },
      "/api/admin/claims/{claimId}/evidence": {
        post: {
          description:
            "Links an evidence item to a claim; the link is append-only.",
          responses: {
            "201": { description: "Linked evidence" },
            "400": { description: "Request validation failed" },
            "401": { description: "Authentication required" },
            "403": { description: "Administrator or editor role required" },
            "404": { description: "Claim does not exist" },
            "409": { description: "Evidence is already linked" },
            "422": { description: "Evidence record not found" },
          },
        },
      },
      "/api/admin/claims/{claimId}/reassess": {
        post: {
          description:
            "Proposes a reassessment and returns the current state plus the evidence needed; never writes an assessment.",
          responses: {
            "200": { description: "Reassessment proposal" },
            "400": { description: "Request validation failed" },
            "401": { description: "Authentication required" },
            "403": { description: "Administrator or editor role required" },
            "404": { description: "Claim does not exist" },
          },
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
