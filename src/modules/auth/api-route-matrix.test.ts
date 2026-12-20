import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  apiRouteMatrix,
  type ApiRouteExpectation,
} from "@/modules/auth/api-route-matrix";
import { roleHasPermission, type IluminarRole } from "@/modules/auth/roles";
import {
  redactReviewerIdentities,
  reviewerIdentityKeys,
} from "@/modules/auth/reviewer-visibility";
import { redactSensitive } from "@/modules/agents/redaction";

const projectRoot = process.cwd();
const apiRoot = path.join(projectRoot, "src/app/api");

function listRouteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listRouteFiles(fullPath);
    return entry.name === "route.ts" ? [fullPath] : [];
  });
}

function relativePath(file: string): string {
  return path.relative(projectRoot, file).split(path.sep).join("/");
}

function routeSource(file: string): string {
  return readFileSync(path.join(projectRoot, file), "utf8");
}

const handlerPattern = /export async function (GET|POST|PUT|PATCH|DELETE)\(/g;

function handlerBodies(source: string): Map<string, string> {
  const matches = Array.from(source.matchAll(handlerPattern));
  const bodies = new Map<string, string>();
  matches.forEach((match, index) => {
    const start = match.index ?? 0;
    const end =
      index + 1 < matches.length
        ? (matches[index + 1].index ?? source.length)
        : source.length;
    bodies.set(match[1], source.slice(start, end));
  });
  return bodies;
}

/** Payload expressions passed to `Response.json(...)`, balanced by parens. */
function responsePayloads(source: string): string[] {
  // Comments are prose, not response fields, and may name forbidden columns.
  const content = source.replace(/^\s*\/\/[^\n]*/gm, "");
  const marker = "Response.json(";
  const payloads: string[] = [];
  let index = content.indexOf(marker);
  while (index > -1) {
    let cursor = index + marker.length;
    let depth = 1;
    while (cursor < content.length && depth > 0) {
      const character = content[cursor];
      if (character === "(") depth += 1;
      else if (character === ")") depth -= 1;
      cursor += 1;
    }
    payloads.push(content.slice(index + marker.length, cursor - 1));
    index = content.indexOf(marker, cursor);
  }
  return payloads;
}

const allRoles: readonly IluminarRole[] = [
  "administrator",
  "editor",
  "reviewer",
  "analyst",
  "read_only",
];

/**
 * Roles that may hold each permission. Update together with
 * `src/modules/auth/roles.ts`; a change here is an authorization change.
 */
const permissionRoleExpectations: Record<string, readonly IluminarRole[]> = {
  "users.manage": ["administrator"],
  "sources.manage": ["administrator", "editor"],
  "editorial.mutate": ["administrator", "editor", "reviewer"],
  "editorial.propose": ["administrator", "editor", "reviewer", "analyst"],
  "ingestion.run": ["administrator", "editor"],
  "content.read": [
    "administrator",
    "editor",
    "reviewer",
    "analyst",
    "read_only",
  ],
};

function rolesWithPermission(permission: string): IluminarRole[] {
  return allRoles.filter((role) => roleHasPermission(role, permission));
}

function permissionsInMatrix(): string[] {
  const permissions = new Set<string>();
  for (const route of apiRouteMatrix) {
    for (const expectation of Object.values(route.methods)) {
      if (expectation.permission) permissions.add(expectation.permission);
    }
  }
  return [...permissions].sort();
}

function mutations(route: ApiRouteExpectation) {
  return Object.entries(route.methods).filter(([method]) =>
    ["POST", "PUT", "PATCH", "DELETE"].includes(method),
  );
}

describe("API route security matrix", () => {
  it("covers every route handler file exactly once", () => {
    const actual = listRouteFiles(apiRoot).map(relativePath).sort();
    const expected = apiRouteMatrix.map((route) => route.file).sort();
    expect(new Set(expected).size).toBe(expected.length);
    expect(actual).toEqual(expected);
  });

  it("matches the handlers exported by each route file", () => {
    for (const route of apiRouteMatrix) {
      const handlers = [
        ...handlerBodies(routeSource(route.file)).keys(),
      ].sort();
      expect(handlers, route.file).toEqual(Object.keys(route.methods).sort());
    }
  });

  it("declares a permission for every protected handler", () => {
    for (const route of apiRouteMatrix) {
      for (const [method, expectation] of Object.entries(route.methods)) {
        if (expectation.auth === "permission") {
          expect(
            expectation.permission,
            `${method} ${route.path}`,
          ).toBeTruthy();
        } else {
          expect(expectation.permission).toBeUndefined();
        }
      }
    }
  });

  it("enforces the expected authentication and permission per handler", () => {
    for (const route of apiRouteMatrix) {
      const bodies = handlerBodies(routeSource(route.file));
      for (const [method, expectation] of Object.entries(route.methods)) {
        const body = bodies.get(method);
        expect(body, `${method} ${route.path}`).toBeDefined();
        if (!body) continue;
        if (expectation.auth === "permission") {
          const guardCall =
            expectation.guard === "administrator"
              ? "requireAdministratorApi(request)"
              : `requirePermission(request, "${expectation.permission}")`;
          const permissionIndex = body.indexOf(guardCall);
          expect(permissionIndex, `${method} ${route.path}`).toBeGreaterThan(
            -1,
          );
          const bodyParseIndex = body.indexOf("request.json()");
          if (bodyParseIndex > -1) {
            expect(
              permissionIndex,
              `${method} ${route.path} must authorize before parsing the body`,
            ).toBeLessThan(bodyParseIndex);
          }
        } else if (expectation.auth === "public") {
          expect(body, `${method} ${route.path}`).not.toMatch(
            /requirePermission|getSession/,
          );
        } else if (expectation.auth === "optional-session") {
          expect(body, `${method} ${route.path}`).toContain(
            'requirePermission(request, "content.read")',
          );
          expect(body, `${method} ${route.path}`).toMatch(
            /const canViewReviewerIdentities =\s*viewer\.ok;/,
          );
        } else {
          expect(body, `${method} ${route.path}`).toMatch(
            /getSession\(request\)/,
          );
        }
      }
    }
  });

  it("validates the origin of every mutation before doing work", () => {
    for (const route of apiRouteMatrix) {
      const bodies = handlerBodies(routeSource(route.file));
      for (const [method, expectation] of mutations(route)) {
        const body = bodies.get(method) ?? "";
        expect(expectation.csrf, `${method} ${route.path}`).toBe(true);
        expect(body, `${method} ${route.path}`).toContain(
          "validateMutationOrigin(request)",
        );
        expect(body).toContain("if (csrf) return csrf;");
        const csrfIndex = body.indexOf("validateMutationOrigin(request)");
        const permissionIndex = body.indexOf("requirePermission(request");
        if (permissionIndex > -1) {
          expect(
            csrfIndex,
            `${method} ${route.path} must validate origin before authorization`,
          ).toBeLessThan(permissionIndex);
        }
      }
    }
  });

  it("parses every dynamic path parameter as a UUID", () => {
    for (const route of apiRouteMatrix) {
      const source = routeSource(route.file);
      const bodies = handlerBodies(source);
      for (const [method, expectation] of Object.entries(route.methods)) {
        const body = bodies.get(method) ?? "";
        for (const parameter of expectation.uuidParams ?? []) {
          const declaredInline = source.includes(
            `${parameter}: z.string().uuid()`,
          );
          const declaredInSharedModule = expectation.uuidParamsSource
            ? routeSource(expectation.uuidParamsSource).includes(
                `${parameter}: z.string().uuid()`,
              )
            : false;
          expect(
            declaredInline || declaredInSharedModule,
            `${method} ${route.path}`,
          ).toBe(true);
          expect(body, `${method} ${route.path}`).toMatch(
            /parse\(\s*await (?:context\.)?params\s*,?\s*\)/,
          );
        }
      }
    }
  });

  it("keeps the documented role grants for every permission in the matrix", () => {
    expect(permissionsInMatrix()).toEqual(
      Object.keys(permissionRoleExpectations).sort(),
    );
    for (const [permission, expectedRoles] of Object.entries(
      permissionRoleExpectations,
    )) {
      expect(rolesWithPermission(permission), permission).toEqual([
        ...expectedRoles,
      ]);
    }
  });

  it("denies mutation permissions to read-only and analyst roles", () => {
    for (const route of apiRouteMatrix) {
      for (const [method, expectation] of mutations(route)) {
        const permission = expectation.permission;
        if (!permission) continue;
        expect(
          roleHasPermission("read_only", permission),
          `${method} ${route.path} must deny read_only`,
        ).toBe(false);
        if (permission === "editorial.propose") {
          // Analysts may submit proposals (disputes) but never mutate.
          expect(roleHasPermission("analyst", permission)).toBe(true);
        } else {
          expect(
            roleHasPermission("analyst", permission),
            `${method} ${route.path} must deny analyst`,
          ).toBe(false);
        }
      }
    }
  });

  it("redacts lease hashes and credential fields from agent task payloads", () => {
    const payload = {
      leaseTokenHash: "a".repeat(64),
      apiKey: "provider-secret",
      authorization: "Bearer session-secret",
      nested: {
        clientSecret: "client-secret",
        inputTokens: 42,
        outputTokens: 7,
        leaseExpiresAt: "2026-12-20T00:00:00.000Z",
      },
    };
    const redacted = redactSensitive(payload) as Record<string, unknown>;
    expect(redacted.leaseTokenHash).toBe("[redacted]");
    expect(redacted.apiKey).toBe("[redacted]");
    expect(redacted.authorization).toBe("[redacted]");
    expect(redacted.nested).toMatchObject({
      clientSecret: "[redacted]",
      inputTokens: 42,
      outputTokens: 7,
      leaseExpiresAt: "2026-12-20T00:00:00.000Z",
    });
  });

  it("never returns lease hashes or attempt request metadata from agent task routes", () => {
    for (const file of [
      "src/app/api/agents/tasks/route.ts",
      "src/app/api/agents/tasks/[taskId]/route.ts",
    ]) {
      const source = routeSource(file);
      const leaseOccurrences = source.match(/leaseTokenHash[^,\n]*/g) ?? [];
      expect(leaseOccurrences.length, file).toBeGreaterThan(0);
      for (const occurrence of leaseOccurrences) {
        expect(occurrence.trim(), file).toBe("leaseTokenHash: undefined");
      }
    }
    const detail = routeSource("src/app/api/agents/tasks/[taskId]/route.ts");
    expect(detail).toContain("requestMetadata: undefined");
    expect(detail).toContain("input: redactSensitive(task.input)");
    expect(detail).toContain("output: redactSensitive(task.output)");
    expect(detail).toContain(
      "executionMetadata: redactSensitive(task.executionMetadata)",
    );
    const list = routeSource("src/app/api/agents/tasks/route.ts");
    expect(list).toContain(
      "executionMetadata: redactSensitive(row.executionMetadata)",
    );
  });

  it("keeps private source-policy correspondence out of the public directory", () => {
    const source = routeSource(
      "src/app/api/source-directory/[entryId]/route.ts",
    );
    expect(source).not.toContain("contactHistory");
    expect(source).not.toContain("supportingEvidence");
  });

  it("redacts reviewer identifiers from anonymous source-directory projections", () => {
    for (const file of [
      "src/app/api/source-directory/route.ts",
      "src/app/api/source-directory/[entryId]/route.ts",
    ]) {
      const source = routeSource(file);
      expect(source, file).toContain(
        'requirePermission(request, "content.read")',
      );
      expect(source, file).toContain("canViewReviewerIdentities");
      expect(source, file).toContain("redactReviewerIdentities(");
      // History rows must be projected, never returned as whole table rows.
      expect(source, file).not.toMatch(/roles: roles,/);
      expect(source, file).not.toMatch(/verificationHistory: attempts,/);
      expect(source, file).not.toMatch(/roleReviewHistory,/);
    }
  });

  it("keeps framing review authorization, actor attribution, and redaction explicit", () => {
    const file =
      "src/app/api/framing-assessments/[assessmentId]/review/route.ts";
    const source = routeSource(file);
    const bodies = handlerBodies(source);
    const post = bodies.get("POST") ?? "";
    const get = bodies.get("GET") ?? "";

    expect(post).toContain('requirePermission(request, "editorial.mutate")');
    expect(post).toContain("reviewBodySchema.parse(await request.json())");
    expect(post).toContain("reviewerUserId: authorization.user.id");
    expect(post).toContain('"REVIEW_CONFLICT"');
    expect(post).toContain("409");
    expect(post).toContain("404");
    // The body schema is strict and never declares reviewerUserId.
    expect(source).toContain(".strict()");
    expect(source).toContain("credential-free HTTP or HTTPS URL");
    expect(source).not.toContain("reviewerUserId: z.");

    expect(get).toContain('requirePermission(request, "content.read")');
    expect(get).toContain("roleHasPermission(");
    expect(get).toContain('"users.manage"');
    expect(source).toContain(".max(50)");
    expect(get).toContain(
      "canViewReviewerIdentity ? row.reviewerUserId : null",
    );
  });

  it("keeps orientation administration administrator-only with session reviewer identity", () => {
    const listFile = "src/app/api/admin/orientation/route.ts";
    const reviewFile =
      "src/app/api/admin/orientation/[assessmentId]/review/route.ts";
    const listSource = routeSource(listFile);
    const reviewSource = routeSource(reviewFile);

    for (const [file, source] of [
      [listFile, listSource],
      [reviewFile, reviewSource],
    ] as const) {
      expect(source, file).toContain("requireAdministratorApi(request)");
      // Reviewer identity is never accepted from the client.
      expect(source, file).not.toMatch(/body\.reviewer(UserId|Label)/);
    }

    const serviceSource = routeSource(
      "src/modules/auth/orientation-administration.ts",
    );
    expect(serviceSource).toContain(".strict()");
    expect(serviceSource).not.toContain("reviewerUserId: z.");
    expect(serviceSource).not.toContain("reviewerLabel: z.");

    const listBodies = handlerBodies(listSource);
    const get = listBodies.get("GET") ?? "";
    const post = listBodies.get("POST") ?? "";

    // Flat contract: no nested data.data and no umbrella catalogue.
    expect(get).toContain(
      "Response.json(await listOrientationAssessments(query))",
    );
    expect(get).not.toContain("data: {");
    expect(get).not.toContain("umbrellaCatalogue");

    expect(post).toContain(
      "orientationProposalSchema.parse(await request.json())",
    );
    expect(post).toContain("reviewerUserId: authorization.user.id");
    expect(post).toContain("reviewerLabel: authorization.user.displayName");

    const reviewPost = handlerBodies(reviewSource).get("POST") ?? "";
    expect(reviewPost).toContain("paramsSchema.parse(await context.params)");
    expect(reviewPost).toContain(
      "orientationReviewSchema.parse(await request.json())",
    );
    expect(reviewPost).toContain("reviewerUserId: authorization.user.id");
    expect(reviewPost).toContain(
      "reviewerLabel: authorization.user.displayName",
    );
    expect(reviewPost).toContain("OrientationServiceError");
  });

  it("never mutates a prior orientation assessment when reviewing", () => {
    const source = routeSource(
      "src/modules/auth/orientation-administration.ts",
    );
    expect(source).toContain("supersedesAssessmentId: assessment.id");
    expect(source).not.toMatch(/\.update\(orientationAssessments\)/);
  });

  it("does not project credential columns in any route query", () => {
    const credentialColumn =
      /\b(passwordHash|passwordSalt|tokenHash|claimTokenHash)\b/;
    const projection = /(?:select|returning)\(\s*\{([\s\S]*?)\}\s*\)/g;
    for (const route of apiRouteMatrix) {
      const source = routeSource(route.file);
      for (const match of source.matchAll(projection)) {
        expect(match[1], route.file).not.toMatch(credentialColumn);
      }
    }
  });

  it("reads environment secrets only through the validated env module", () => {
    for (const route of apiRouteMatrix) {
      const direct = routeSource(route.file).match(
        /process\.env\.(?!NODE_ENV)[A-Za-z_]+/g,
      );
      expect(direct ?? [], route.file).toEqual([]);
    }
  });

  it("keeps public reader projections free of internal fields", () => {
    // /api/articles is consumed by src/components/real-articles.tsx.
    const articles = routeSource("src/app/api/articles/route.ts");
    expect(articles).not.toMatch(/data: result\.rows,/);
    expect(articles).toContain("data: result.rows.map((row) => ({");
    for (const field of [
      "id: row.id",
      "title: row.title",
      "canonicalUrl: row.canonicalUrl",
      "author: row.author",
      "publishedAt: row.publishedAt",
      "collectedAt: row.collectedAt",
      "permittedExcerpt: row.permittedExcerpt",
      "language: row.language",
      "category: row.category",
      "imageUrl: row.imageUrl",
      "relevanceClassification: row.relevanceClassification",
      "publisherName: row.publisherName",
      "endpointUrl: row.endpointUrl",
      "storyId: row.storyId",
      "storyTitle: row.storyTitle",
      "inclusionReviewStatus: row.inclusionReviewStatus",
    ]) {
      expect(articles, field).toContain(field);
    }

    const articleDetail = routeSource(
      "src/app/api/articles/[articleId]/route.ts",
    );
    expect(articleDetail).not.toMatch(/data: \{ \.\.\.row,/);
    expect(articleDetail).toContain("revisions: revisions.map(");
    expect(articleDetail).toContain(
      "duplicateDecisions: duplicateDecisions.map(",
    );

    for (const file of [
      "src/app/api/content-items/route.ts",
      "src/app/api/entities/route.ts",
      "src/app/api/stories/route.ts",
    ]) {
      expect(routeSource(file), file).not.toMatch(/\.select\(\)/);
    }
    expect(routeSource("src/app/api/content-items/route.ts")).toContain(
      "data: rows.map((row) => ({",
    );
    expect(routeSource("src/app/api/entities/route.ts")).toContain(
      "canonicalName: entities.canonicalName",
    );

    const storyDetail = routeSource("src/app/api/stories/[storyId]/route.ts");
    expect(storyDetail).not.toMatch(/\.\.\.result\.story/);
    expect(storyDetail).not.toMatch(/items: result\.items,/);
    expect(storyDetail).toContain("publisherName: item.publisherName");

    const directoryList = routeSource("src/app/api/source-directory/route.ts");
    expect(directoryList).not.toMatch(/\.\.\.entry,/);
    expect(directoryList).toContain("role: role.role,");
    expect(directoryList).toContain("reviewStatus: role.reviewStatus,");

    const directoryDetail = routeSource(
      "src/app/api/source-directory/[entryId]/route.ts",
    );
    expect(directoryDetail).not.toMatch(/\.\.\.row\.entry,/);
    expect(directoryDetail).not.toMatch(/endpoint: row\.endpoint,/);
    expect(directoryDetail).not.toMatch(/\.\.\.row\.history/);
    // Fields the directory detail UI still consumes.
    for (const field of [
      "rawHeaders: row.entry.rawHeaders",
      "rawCells: row.entry.rawCells",
      "feedParserResult: row.endpoint.feedParserResult",
      "reviewerUserId: row.history.reviewerUserId",
    ]) {
      expect(directoryDetail, field).toContain(field);
    }
  });

  it("rate-limits every public reader GET at most once", () => {
    // The OpenAPI document is a static contract with no data access.
    const exempt = new Set(["/api/openapi.json"]);
    for (const route of apiRouteMatrix) {
      for (const [method, expectation] of Object.entries(route.methods)) {
        const publiclyReachable =
          expectation.auth === "public" ||
          expectation.auth === "optional-session";
        if (!publiclyReachable || method !== "GET") continue;
        const body = handlerBodies(routeSource(route.file)).get(method) ?? "";
        if (exempt.has(route.path)) {
          expect(body, route.path).not.toContain("enforcePublicReadLimit(");
          continue;
        }
        expect(
          body.match(/enforcePublicReadLimit\(/g) ?? [],
          route.path,
        ).toHaveLength(1);
        expect(body, route.path).toContain("if (limited) return limited;");
        // The shared helper owns the 429 shape and Retry-After header.
        expect(body, route.path).not.toContain('"RATE_LIMITED"');
        expect(body, route.path).not.toContain("status: 429");
      }
    }
  });

  it("keeps AI credential routes administrator-only and write-only", () => {
    const providers = routeSource("src/app/api/admin/ai/providers/route.ts");
    const credential = routeSource(
      "src/app/api/admin/ai/providers/[credentialId]/route.ts",
    );
    const test = routeSource(
      "src/app/api/admin/ai/providers/[credentialId]/test/route.ts",
    );
    const routing = routeSource("src/app/api/admin/ai/routing/route.ts");

    for (const source of [providers, credential, test, routing]) {
      expect(source).toContain("requireAdministratorApi(request)");
    }

    // Responses never carry encrypted material or the plaintext secret.
    expect(providers).not.toMatch(/ciphertext:|nonce:|authTag:/);
    expect(providers).not.toMatch(/createdByUserId:\s*(summary|credential)\./);
    expect(providers).toContain("maskedHint: summary.maskedHint");
    expect(providers).toContain("providers: aiProviderRegistry");

    expect(test).toContain("decryptProviderCredentialSecret");
    expect(test).toContain("SECRETS_READ_AUDIT_ACTION");
    expect(test).toContain("return Response.json({ data: result });");
    expect(test).not.toMatch(/console\./);

    expect(credential).toContain("secrets.status_changed");
    expect(credential).toContain("previousStatus");
    expect(routing).toContain('path: "ai.routing"');
    expect(routing).toContain("actorUserId: authorization.user.id");
  });

  it("never returns encrypted material or plaintext secrets from AI credential routes", () => {
    const files = [
      "src/app/api/admin/ai/providers/route.ts",
      "src/app/api/admin/ai/providers/[credentialId]/route.ts",
      "src/app/api/admin/ai/providers/[credentialId]/test/route.ts",
      "src/app/api/admin/ai/routing/route.ts",
    ];
    const forbidden =
      /\b(ciphertext|nonce|authTag|encryptedSecret|plaintext|apiKey|secret)\b/;
    for (const file of files) {
      const payloads = responsePayloads(routeSource(file));
      expect(payloads.length, file).toBeGreaterThan(0);
      for (const payload of payloads) {
        expect(payload, file).not.toMatch(forbidden);
      }
    }
  });

  it("keeps news provider routes administrator-only and secret-free", () => {
    const providers = routeSource("src/app/api/admin/news/providers/route.ts");
    const credential = routeSource(
      "src/app/api/admin/news/providers/[providerKey]/credentials/[credentialId]/route.ts",
    );
    const settings = routeSource(
      "src/app/api/admin/news/providers/[providerKey]/settings/route.ts",
    );
    const check = routeSource(
      "src/app/api/admin/news/providers/[providerKey]/check/route.ts",
    );

    for (const source of [providers, credential, settings, check]) {
      expect(source).toContain("requireAdministratorApi(request)");
    }

    expect(providers).not.toMatch(/ciphertext:|nonce:|authTag:/);
    expect(providers).not.toMatch(/createdByUserId:\s*(summary|credential)\./);
    expect(providers).toContain("maskedHint: credential.maskedHint");
    expect(providers).toContain("ingestionProviders");
    expect(providers).toContain('summarySource: "local_operational_tables"');

    expect(credential).toContain("secrets.status_changed");
    expect(credential).toContain("previousStatus");

    expect(settings).toContain("ingestionProviders");
    expect(settings).toContain("provider.settings.updated");

    expect(check).toContain("networkCalled: false");
    expect(check).toContain("quotaConsumed: false");
    expect(check).not.toMatch(/fetch\(/);
  });

  it("keeps user administration routes administrator-only and credential-free", () => {
    const listFile = "src/app/api/admin/users/route.ts";
    const listSource = routeSource(listFile);
    const listGet = handlerBodies(listSource).get("GET") ?? "";
    expect(listGet).not.toContain("passwordHash");
    expect(listGet).not.toContain("passwordSalt");
    expect(listGet).toContain("activeSessionCount");
    expect(listGet).toContain("userSummaryProjection");

    const role = routeSource("src/app/api/admin/users/[userId]/role/route.ts");
    const status = routeSource(
      "src/app/api/admin/users/[userId]/status/route.ts",
    );
    const revoke = routeSource(
      "src/app/api/admin/users/[userId]/revoke-sessions/route.ts",
    );
    const registration = routeSource(
      "src/app/api/admin/registration-policy/route.ts",
    );

    for (const source of [role, status, revoke, registration]) {
      expect(source).toContain("requireAdministratorApi(request)");
    }
    expect(role).toContain("LAST_ADMINISTRATOR");
    expect(role).toContain("previousRole");
    expect(role).toContain("nextRole");
    expect(role).toContain("selfChange");
    expect(status).toContain(
      "revokeUserSessions(userId, { database: transaction })",
    );
    expect(status).toContain("previousStatus");
    expect(status).toContain("LAST_ADMINISTRATOR");
    expect(revoke).toContain("revokeUserSessions(userId)");
    expect(revoke).toContain("revoked, rationale");
    expect(registration).toContain('path: "registration.policy"');
    expect(registration).toContain("actorUserId: authorization.user.id");
  });

  it("keeps sources and ingestion administration guarded and rationale-validated", () => {
    const sources = routeSource("src/app/api/admin/sources/route.ts");
    const settings = routeSource(
      "src/app/api/admin/sources/[endpointId]/settings/route.ts",
    );
    const summary = routeSource("src/app/api/admin/ingestion/route.ts");
    const failed = routeSource("src/app/api/admin/ingestion/failed/route.ts");

    for (const source of [sources, settings, summary, failed]) {
      expect(source).toContain("requireAdministratorApi(request)");
    }
    expect(settings).toContain(
      "rationale: z.string().trim().min(10).max(3000)",
    );
    expect(settings).toContain("TERMS_NOT_REVIEWED");
    expect(settings).toContain("ROBOTS_DISALLOWED");
    expect(settings).toContain("ACTIVATION_REQUIREMENTS_NOT_MET");
    expect(settings).toContain("source.operational_settings.updated");
    expect(sources).toContain("schedulable");
    expect(sources).not.toContain("feedParserResult");
    expect(summary).toContain("recentHours: RECENT_WINDOW_HOURS");
    expect(summary).toContain("/api/ingestion/runs");
    expect(failed).toContain("/api/ingestion/runs");
    expect(failed).not.toContain("claimTokenHash");
  });

  it("keeps agent administration guarded and free of lease or permission data", () => {
    const agents = routeSource("src/app/api/admin/agents/route.ts");
    const tasks = routeSource("src/app/api/admin/agents/tasks/route.ts");
    const settings = routeSource("src/app/api/admin/agents/[agentId]/route.ts");
    const pause = routeSource(
      "src/app/api/admin/agents/[agentId]/pause/route.ts",
    );
    const resume = routeSource(
      "src/app/api/admin/agents/[agentId]/resume/route.ts",
    );

    for (const source of [agents, tasks, settings, pause, resume]) {
      expect(source).toContain("requireAdministratorApi(request)");
    }
    expect(agents).toContain("agentSummaryProjection");
    expect(agents).not.toContain("permissionScope");
    expect(agents).not.toContain("modelConfig");
    expect(agents).not.toContain("leaseTokenHash");
    expect(tasks).toContain("includePayload");
    expect(tasks).toContain("redactSensitive(");
    expect(tasks).not.toContain("leaseTokenHash:");
    expect(tasks).not.toContain("executionMetadata:");
    for (const source of [settings, pause, resume]) {
      expect(source).toContain("rationaleSchema");
    }
    expect(settings).toContain("AGENT_HAS_NO_CAPABILITIES");
    expect(pause).toContain("AGENT_ALREADY_PAUSED");
    expect(resume).toContain("AGENT_ALREADY_ACTIVE");
  });

  it("keeps configuration administration validated and secret-free", () => {
    const analysis = routeSource("src/app/api/admin/analysis/route.ts");
    const system = routeSource("src/app/api/admin/system-settings/route.ts");
    const helper = routeSource("src/modules/auth/control-center-settings.ts");

    for (const source of [analysis, system]) {
      expect(source).toContain("requireAdministratorApi(request)");
      expect(source).toContain("readNamespaceConfiguration");
      expect(source).toContain("updateNamespaceConfiguration");
      expect(source).toContain(
        "rationale: z.string().trim().min(20).max(1000)",
      );
      expect(source).toContain("ConfigurationValidationError");
    }
    expect(analysis).toContain('const NAMESPACE = "analysis";');
    expect(system).toContain('const PATH = "system.operations";');
    expect(system).toContain("NAMESPACE_NOT_REGISTERED");
    expect(helper).toContain("Unknown configuration key");
    expect(helper).toContain("changedKeys");
    expect(helper).toContain("historyId");
    expect(helper).toContain("setConfigurationValue");
    expect(helper).not.toMatch(/passwordHash|tokenHash|ciphertext/);
  });

  it("keeps session cookies HttpOnly, SameSite=Strict, and Secure in production", () => {
    for (const file of [
      "src/app/api/auth/login/route.ts",
      "src/app/api/auth/logout/route.ts",
    ]) {
      const source = routeSource(file);
      expect(source, file).toContain("HttpOnly");
      expect(source, file).toContain("SameSite=Strict");
      expect(source, file).toContain('"; Secure"');
    }
  });
});

describe("reviewer identity redaction", () => {
  const reviewerId = "034baf03-6425-486d-8fe1-7119bb8d7556";
  const reviewRow = {
    id: "9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
    reviewerUserId: reviewerId,
    reviewedByUserId: reviewerId,
    initiatedByUserId: reviewerId,
    reviewStatus: "reviewed",
    rationale: "Recorded decision rationale",
    createdAt: "2026-12-19T00:00:00.000Z",
  };

  it("omits reviewer identifiers from anonymous projections", () => {
    const redacted = redactReviewerIdentities(reviewRow, false);
    for (const key of reviewerIdentityKeys) {
      expect(redacted).not.toHaveProperty(key);
    }
    expect(redacted).toMatchObject({
      id: reviewRow.id,
      reviewStatus: "reviewed",
      rationale: reviewRow.rationale,
      createdAt: reviewRow.createdAt,
    });
  });

  it("nulls identifiers when the response shape requires the key", () => {
    const redacted = redactReviewerIdentities(reviewRow, false, "null");
    expect(redacted.reviewerUserId).toBeNull();
    expect(redacted.reviewedByUserId).toBeNull();
    expect(redacted.initiatedByUserId).toBeNull();
    expect(redacted.reviewStatus).toBe("reviewed");
  });

  it("preserves identifiers for content.read holders", () => {
    expect(redactReviewerIdentities(reviewRow, true)).toEqual(reviewRow);
    expect(redactReviewerIdentities(reviewRow, true, "null")).toEqual(
      reviewRow,
    );
  });
});
