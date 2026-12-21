/**
 * Expected security contract for every route handler under `src/app/api`.
 *
 * This matrix is the maintained source of truth for the authorization audit.
 * `api-route-matrix.test.ts` fails when a route file is added or removed
 * without updating it, or when a handler stops enforcing the expected
 * permission, CSRF origin check, or UUID path parsing.
 *
 * `public` routes are intentionally reachable without a session because they
 * back the reader experience or the published source directory. They still
 * must not expose operator-only records (see the redaction tests).
 */
export type ApiMethodExpectation = {
  /**
   * `optional-session`: the handler stays public but unlocks extra fields only
   * when the caller holds `content.read`.
   */
  auth:
    | "public"
    | "session"
    | "optional-session"
    | "optional-session-public"
    | "permission";
  /** Required when `auth` is `permission`. */
  permission?: string;
  /**
   * Optional guard used instead of a bare permission check. `administrator`
   * means the handler calls `requireAdministratorApi`;
   * `administrator-or-editor` means it calls
   * `requireAdministratorOrEditorApi`.
   */
  guard?: "administrator" | "administrator-or-editor";
  /** Mutations must validate the request origin before doing any work. */
  csrf?: boolean;
  /** Path parameters that must be parsed with `z.string().uuid()`. */
  uuidParams?: readonly string[];
  /** Module declaring a shared UUID params schema when it is not inline. */
  uuidParamsSource?: string;
};

export type ApiRouteExpectation = {
  /** URL path, with dynamic segments written as `[param]`. */
  path: string;
  /** Repository-relative route file. */
  file: string;
  methods: Partial<
    Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", ApiMethodExpectation>
  >;
};

export const apiRouteMatrix: readonly ApiRouteExpectation[] = [
  {
    path: "/api/admin/claims",
    file: "src/app/api/admin/claims/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/claims/[claimId]",
    file: "src/app/api/admin/claims/[claimId]/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        uuidParams: ["claimId"],
      },
    },
  },
  {
    path: "/api/admin/claims/[claimId]/assessments",
    file: "src/app/api/admin/claims/[claimId]/assessments/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        csrf: true,
        uuidParams: ["claimId"],
      },
    },
  },
  {
    path: "/api/admin/claims/[claimId]/evidence",
    file: "src/app/api/admin/claims/[claimId]/evidence/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        csrf: true,
        uuidParams: ["claimId"],
      },
    },
  },
  {
    path: "/api/admin/claims/[claimId]/reassess",
    file: "src/app/api/admin/claims/[claimId]/reassess/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        csrf: true,
        uuidParams: ["claimId"],
      },
    },
  },
  {
    path: "/api/admin/evidence",
    file: "src/app/api/admin/evidence/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/audit",
    file: "src/app/api/admin/audit/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/overview",
    file: "src/app/api/admin/overview/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/ai/providers",
    file: "src/app/api/admin/ai/providers/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/ai/providers/[credentialId]",
    file: "src/app/api/admin/ai/providers/[credentialId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["credentialId"],
      },
    },
  },
  {
    path: "/api/admin/ai/providers/[credentialId]/test",
    file: "src/app/api/admin/ai/providers/[credentialId]/test/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["credentialId"],
      },
    },
  },
  {
    path: "/api/admin/ai/routing",
    file: "src/app/api/admin/ai/routing/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/agents",
    file: "src/app/api/admin/agents/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/agents/tasks",
    file: "src/app/api/admin/agents/tasks/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/agents/[agentId]",
    file: "src/app/api/admin/agents/[agentId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["agentId"],
        uuidParamsSource: "src/modules/auth/agent-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/agents/[agentId]/pause",
    file: "src/app/api/admin/agents/[agentId]/pause/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["agentId"],
        uuidParamsSource: "src/modules/auth/agent-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/agents/[agentId]/resume",
    file: "src/app/api/admin/agents/[agentId]/resume/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["agentId"],
        uuidParamsSource: "src/modules/auth/agent-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/news/providers",
    file: "src/app/api/admin/news/providers/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/news/providers/[providerKey]/credentials/[credentialId]",
    file: "src/app/api/admin/news/providers/[providerKey]/credentials/[credentialId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["credentialId"],
      },
    },
  },
  {
    path: "/api/admin/news/providers/[providerKey]/settings",
    file: "src/app/api/admin/news/providers/[providerKey]/settings/route.ts",
    methods: {
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/news/providers/[providerKey]/check",
    file: "src/app/api/admin/news/providers/[providerKey]/check/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/orientation",
    file: "src/app/api/admin/orientation/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/orientation/[assessmentId]/review",
    file: "src/app/api/admin/orientation/[assessmentId]/review/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["assessmentId"],
      },
    },
  },
  {
    path: "/api/admin/practice",
    file: "src/app/api/admin/practice/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
      },
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/practice/[assessmentId]/review",
    file: "src/app/api/admin/practice/[assessmentId]/review/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        guard: "administrator-or-editor",
        csrf: true,
        uuidParams: ["assessmentId"],
      },
    },
  },
  {
    path: "/api/admin/research",
    file: "src/app/api/admin/research/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/research/[findingId]/review",
    file: "src/app/api/admin/research/[findingId]/review/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["findingId"],
      },
    },
  },
  {
    path: "/api/admin/research/[findingId]/escalate",
    file: "src/app/api/admin/research/[findingId]/escalate/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["findingId"],
      },
    },
  },
  {
    path: "/api/admin/research/[findingId]/propose-orientation",
    file: "src/app/api/admin/research/[findingId]/propose-orientation/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["findingId"],
      },
    },
  },
  {
    path: "/api/admin/users",
    file: "src/app/api/admin/users/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/users/[userId]/role",
    file: "src/app/api/admin/users/[userId]/role/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["userId"],
        uuidParamsSource: "src/modules/auth/user-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/users/[userId]/status",
    file: "src/app/api/admin/users/[userId]/status/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["userId"],
        uuidParamsSource: "src/modules/auth/user-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/users/[userId]/revoke-sessions",
    file: "src/app/api/admin/users/[userId]/revoke-sessions/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["userId"],
        uuidParamsSource: "src/modules/auth/user-administration.ts",
      },
    },
  },
  {
    path: "/api/admin/registration-policy",
    file: "src/app/api/admin/registration-policy/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/analysis",
    file: "src/app/api/admin/analysis/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/system-settings",
    file: "src/app/api/admin/system-settings/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
      },
    },
  },
  {
    path: "/api/admin/sources",
    file: "src/app/api/admin/sources/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/sources/[endpointId]/settings",
    file: "src/app/api/admin/sources/[endpointId]/settings/route.ts",
    methods: {
      PUT: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
        csrf: true,
        uuidParams: ["endpointId"],
      },
    },
  },
  {
    path: "/api/admin/ingestion",
    file: "src/app/api/admin/ingestion/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/admin/ingestion/failed",
    file: "src/app/api/admin/ingestion/failed/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "users.manage",
        guard: "administrator",
      },
    },
  },
  {
    path: "/api/agents",
    file: "src/app/api/agents/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/agents/tasks",
    file: "src/app/api/agents/tasks/route.ts",
    methods: {
      GET: { auth: "permission", permission: "editorial.propose" },
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
      },
    },
  },
  {
    path: "/api/agents/tasks/[taskId]",
    file: "src/app/api/agents/tasks/[taskId]/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "editorial.propose",
        uuidParams: ["taskId"],
      },
      DELETE: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["taskId"],
      },
    },
  },
  {
    path: "/api/articles",
    file: "src/app/api/articles/route.ts",
    methods: { GET: { auth: "public" } },
  },
  {
    path: "/api/articles/[articleId]",
    file: "src/app/api/articles/[articleId]/route.ts",
    methods: {
      GET: { auth: "public", uuidParams: ["articleId"] },
    },
  },
  {
    path: "/api/articles/[articleId]/framing-analysis",
    file: "src/app/api/articles/[articleId]/framing-analysis/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["articleId"],
      },
    },
  },
  {
    path: "/api/articles/[articleId]/relevance-review",
    file: "src/app/api/articles/[articleId]/relevance-review/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["articleId"],
      },
    },
  },
  {
    path: "/api/articles/relevance-reviews",
    file: "src/app/api/articles/relevance-reviews/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/auth/register",
    file: "src/app/api/auth/register/route.ts",
    methods: { POST: { auth: "public", csrf: true } },
  },
  {
    path: "/api/account/profile",
    file: "src/app/api/account/profile/route.ts",
    methods: {
      GET: { auth: "session" },
      PATCH: { auth: "session", csrf: true },
    },
  },
  {
    path: "/api/account/password",
    file: "src/app/api/account/password/route.ts",
    methods: { POST: { auth: "session", csrf: true } },
  },
  {
    path: "/api/account/export",
    file: "src/app/api/account/export/route.ts",
    methods: { GET: { auth: "session" } },
  },
  {
    path: "/api/account/delete",
    file: "src/app/api/account/delete/route.ts",
    methods: { POST: { auth: "session", csrf: true } },
  },
  {
    path: "/api/account/feedback",
    file: "src/app/api/account/feedback/route.ts",
    methods: { POST: { auth: "optional-session-public", csrf: true } },
  },
  {
    path: "/api/account/library",
    file: "src/app/api/account/library/route.ts",
    methods: { GET: { auth: "session" } },
  },
  {
    path: "/api/account/library/articles/[contentItemId]",
    file: "src/app/api/account/library/articles/[contentItemId]/route.ts",
    methods: {
      POST: {
        auth: "session",
        csrf: true,
        uuidParams: ["contentItemId"],
      },
      DELETE: {
        auth: "session",
        csrf: true,
        uuidParams: ["contentItemId"],
      },
    },
  },
  {
    path: "/api/account/library/stories/[storyClusterId]",
    file: "src/app/api/account/library/stories/[storyClusterId]/route.ts",
    methods: {
      POST: {
        auth: "session",
        csrf: true,
        uuidParams: ["storyClusterId"],
      },
      DELETE: {
        auth: "session",
        csrf: true,
        uuidParams: ["storyClusterId"],
      },
    },
  },
  {
    path: "/api/account/library/categories",
    file: "src/app/api/account/library/categories/route.ts",
    methods: {
      POST: { auth: "session", csrf: true },
      DELETE: { auth: "session", csrf: true },
    },
  },
  {
    path: "/api/account/library/publishers",
    file: "src/app/api/account/library/publishers/route.ts",
    methods: {
      POST: { auth: "session", csrf: true },
      DELETE: { auth: "session", csrf: true },
    },
  },
  {
    path: "/api/auth/login",
    file: "src/app/api/auth/login/route.ts",
    methods: { POST: { auth: "public", csrf: true } },
  },
  {
    path: "/api/auth/logout",
    file: "src/app/api/auth/logout/route.ts",
    methods: { POST: { auth: "session", csrf: true } },
  },
  {
    path: "/api/auth/me",
    file: "src/app/api/auth/me/route.ts",
    methods: { GET: { auth: "session" } },
  },
  {
    path: "/api/claims/[claimId]/assessments",
    file: "src/app/api/claims/[claimId]/assessments/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["claimId"],
      },
    },
  },
  {
    path: "/api/content-items",
    file: "src/app/api/content-items/route.ts",
    methods: { GET: { auth: "public" } },
  },
  {
    path: "/api/disputes",
    file: "src/app/api/disputes/route.ts",
    methods: {
      POST: { auth: "permission", permission: "editorial.propose", csrf: true },
    },
  },
  {
    path: "/api/disputes/[disputeId]",
    file: "src/app/api/disputes/[disputeId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["disputeId"],
      },
    },
  },
  {
    path: "/api/entities",
    file: "src/app/api/entities/route.ts",
    methods: {
      GET: { auth: "public" },
      POST: { auth: "permission", permission: "sources.manage", csrf: true },
    },
  },
  {
    path: "/api/framing-assessments/[assessmentId]/review",
    file: "src/app/api/framing-assessments/[assessmentId]/review/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "content.read",
        uuidParams: ["assessmentId"],
      },
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["assessmentId"],
      },
    },
  },
  {
    path: "/api/ingestion/due",
    file: "src/app/api/ingestion/due/route.ts",
    methods: {
      POST: { auth: "permission", permission: "ingestion.run", csrf: true },
    },
  },
  {
    path: "/api/ingestion/jobs/[jobId]/retry",
    file: "src/app/api/ingestion/jobs/[jobId]/retry/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "ingestion.run",
        csrf: true,
        uuidParams: ["jobId"],
      },
    },
  },
  {
    path: "/api/ingestion/rejected",
    file: "src/app/api/ingestion/rejected/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/ingestion/run/[endpointId]",
    file: "src/app/api/ingestion/run/[endpointId]/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "ingestion.run",
        csrf: true,
        uuidParams: ["endpointId"],
      },
    },
  },
  {
    path: "/api/ingestion/runs",
    file: "src/app/api/ingestion/runs/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/ingestion/sources",
    file: "src/app/api/ingestion/sources/route.ts",
    methods: {
      GET: { auth: "permission", permission: "content.read" },
      POST: { auth: "permission", permission: "sources.manage", csrf: true },
    },
  },
  {
    path: "/api/ingestion/sources/[endpointId]",
    file: "src/app/api/ingestion/sources/[endpointId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "sources.manage",
        csrf: true,
        uuidParams: ["endpointId"],
      },
    },
  },
  {
    path: "/api/onboarding",
    file: "src/app/api/onboarding/route.ts",
    methods: { GET: { auth: "permission", permission: "sources.manage" } },
  },
  {
    path: "/api/onboarding/[entryId]",
    file: "src/app/api/onboarding/[entryId]/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "sources.manage",
        uuidParams: ["entryId"],
      },
    },
  },
  {
    path: "/api/onboarding/[entryId]/correspondence",
    file: "src/app/api/onboarding/[entryId]/correspondence/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "sources.manage",
        csrf: true,
        uuidParams: ["entryId"],
      },
    },
  },
  {
    path: "/api/openapi.json",
    file: "src/app/api/openapi.json/route.ts",
    methods: { GET: { auth: "public" } },
  },
  {
    path: "/api/providers",
    file: "src/app/api/providers/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/relationships",
    file: "src/app/api/relationships/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/relationships/[relationshipId]/review",
    file: "src/app/api/relationships/[relationshipId]/review/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "sources.manage",
        csrf: true,
        uuidParams: ["relationshipId"],
      },
    },
  },
  {
    path: "/api/reviews",
    file: "src/app/api/reviews/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
      },
    },
  },
  {
    path: "/api/source-directory",
    file: "src/app/api/source-directory/route.ts",
    methods: { GET: { auth: "optional-session" } },
  },
  {
    path: "/api/source-directory/[entryId]",
    file: "src/app/api/source-directory/[entryId]/route.ts",
    methods: {
      GET: { auth: "optional-session", uuidParams: ["entryId"] },
    },
  },
  {
    path: "/api/source-directory/[entryId]/roles/[roleId]",
    file: "src/app/api/source-directory/[entryId]/roles/[roleId]/route.ts",
    methods: {
      PATCH: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["entryId", "roleId"],
      },
    },
  },
  {
    path: "/api/source-directory/[entryId]/verify-feed",
    file: "src/app/api/source-directory/[entryId]/verify-feed/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "ingestion.run",
        csrf: true,
        uuidParams: ["entryId"],
      },
    },
  },
  {
    path: "/api/source-directory/import",
    file: "src/app/api/source-directory/import/route.ts",
    methods: {
      POST: { auth: "permission", permission: "sources.manage", csrf: true },
    },
  },
  {
    path: "/api/sources/[endpointId]/metadata",
    file: "src/app/api/sources/[endpointId]/metadata/route.ts",
    methods: {
      GET: {
        auth: "permission",
        permission: "sources.manage",
        uuidParams: ["endpointId"],
      },
      POST: {
        auth: "permission",
        permission: "sources.manage",
        csrf: true,
        uuidParams: ["endpointId"],
      },
    },
  },
  {
    path: "/api/sources/intelligence",
    file: "src/app/api/sources/intelligence/route.ts",
    methods: { GET: { auth: "permission", permission: "content.read" } },
  },
  {
    path: "/api/stories",
    file: "src/app/api/stories/route.ts",
    methods: { GET: { auth: "public" } },
  },
  {
    path: "/api/stories/[storyId]",
    file: "src/app/api/stories/[storyId]/route.ts",
    methods: { GET: { auth: "public", uuidParams: ["storyId"] } },
  },
  {
    path: "/api/stories/[storyId]/correction",
    file: "src/app/api/stories/[storyId]/correction/route.ts",
    methods: {
      POST: {
        auth: "permission",
        permission: "editorial.mutate",
        csrf: true,
        uuidParams: ["storyId"],
      },
    },
  },
];
