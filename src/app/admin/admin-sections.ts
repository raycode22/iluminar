export type AdminSection = {
  slug: string;
  label: string;
  href: string;
  permission: string;
  description: string;
};

export const adminSections: AdminSection[] = [
  {
    slug: "",
    label: "Overview",
    href: "/admin",
    permission: "Administrator session",
    description:
      "System health, ingestion, agents, model usage, audit activity, and derived alerts.",
  },
  {
    slug: "ai-providers",
    label: "AI providers",
    href: "/admin/ai-providers",
    permission: "users.manage",
    description:
      "Configured model providers, credential presence, quotas, and collection health. Secrets are never displayed.",
  },
  {
    slug: "models",
    label: "Models & routing",
    href: "/admin/models",
    permission: "users.manage",
    description:
      "Which model serves which task, routing rules, limits, and fallback behavior.",
  },
  {
    slug: "news-providers",
    label: "News APIs",
    href: "/admin/news-providers",
    permission: "users.manage",
    description:
      "News provider eligibility, enabled state, credentials, quotas, and recent collection runs.",
  },
  {
    slug: "sources",
    label: "Sources",
    href: "/admin/sources",
    permission: "sources.manage",
    description:
      "Publisher and endpoint registry, collection policy, verification, and activation state.",
  },
  {
    slug: "aggregator",
    label: "Aggregator catalog",
    href: "/admin/aggregator",
    permission: "Administrator session",
    description:
      "Aggregator-ready source catalog: tiering, ingestion routing, native and Google News bridge availability, feed status, and security flags. Availability is not collection permission.",
  },
  {
    slug: "ingestion",
    label: "Ingestion",
    href: "/admin/ingestion",
    permission: "ingestion.run",
    description:
      "Ingestion jobs, leases, retries, failures, and per-source collection results.",
  },
  {
    slug: "agents",
    label: "Agents",
    href: "/admin/agents",
    permission: "users.manage",
    description:
      "Agent definitions, autonomy levels, allowed tools, task queues, and failures.",
  },
  {
    slug: "analysis",
    label: "Analysis",
    href: "/admin/analysis",
    permission: "editorial.mutate",
    description:
      "Framing, coverage, ownership, and claim assessments with method versions and review state.",
  },
  {
    slug: "methodologies",
    label: "Methodologies",
    href: "/admin/methodologies",
    permission: "Administrator session",
    description:
      "Registered methodology versions, effective dates, publication state, and stored assessment counts. Append-only; historical assessments keep their original version.",
  },
  {
    slug: "orientation",
    label: "Orientation",
    href: "/admin/orientation",
    permission: "editorial.mutate",
    description:
      "Publisher orientation assessments, evidence, umbrella descriptions, and human review state.",
  },
  {
    slug: "practice",
    label: "Editorial practice",
    href: "/admin/practice",
    permission: "editorial.mutate",
    description:
      "Separate editorial-practice assessments for verification and transparency, reporting-versus-opinion separation, and advocacy or partisanship. Descriptive and time-bound; never one credibility score.",
  },
  {
    slug: "research",
    label: "Research",
    href: "/admin/research",
    permission: "editorial.mutate",
    description:
      "Evidence-backed research findings about ownership, affiliation, funding, syndication, conflict disclosure, and identity. A finding is a proposal, never an automatic relationship.",
  },
  {
    slug: "users",
    label: "Users & roles",
    href: "/admin/users",
    permission: "users.manage",
    description:
      "User accounts, roles, status, sessions, and credential lifecycle. Passwords are never shown.",
  },
  {
    slug: "review",
    label: "Review center",
    href: "/admin/review",
    permission: "editorial.mutate",
    description:
      "Queued human reviews for sources, relationships, framing, relevance, and claims.",
  },
  {
    slug: "framing-review",
    label: "Framing review",
    href: "/admin/framing-review",
    permission: "editorial.mutate",
    description:
      "Machine-generated article framing drafts, their append-only human reviews, and accept, dispute, or correct decisions with evidence references.",
  },
  {
    slug: "evidence",
    label: "Evidence & claims",
    href: "/admin/evidence",
    permission: "editorial.mutate",
    description:
      "Recorded evidence sources and extracted claims with review states. A claim is not a verified fact.",
  },
  {
    slug: "claims",
    label: "Claims",
    href: "/admin/claims",
    permission: "editorial.mutate",
    description:
      "Candidate factual statements from source articles, their evidence links, and review state. A claim is not a verified fact.",
  },
  {
    slug: "security",
    label: "Security & audit",
    href: "/admin/security",
    permission: "users.manage",
    description:
      "Audit events, login throttling, session revocation, and security-relevant configuration.",
  },
  {
    slug: "system-settings",
    label: "System settings",
    href: "/admin/system-settings",
    permission: "users.manage",
    description:
      "Deployment environment, retention, feature configuration, and operational limits.",
  },
];

export function findAdminSection(slug: string[] | undefined) {
  const key = slug?.[0] ?? "";
  return adminSections.find((section) => section.slug === key) ?? null;
}
