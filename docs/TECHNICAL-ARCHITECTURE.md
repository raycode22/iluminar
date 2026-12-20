# Technical Architecture — Iluminar

## 1. Status

This is the agreed local-first architecture baseline. The product domain must support Philippine media intelligence across multiple source entities and digital formats. Hosted deployment is later and must be validated against current platform capabilities before implementation.

## 2. Baseline stack

- Strict TypeScript; supported Node.js LTS pinned at implementation time; pnpm.
- React + Next.js App Router.
- Tailwind CSS v4 + daisyUI v5, subject to compatibility/accessibility review.
- PostgreSQL + Drizzle ORM/Drizzle Kit + Zod.
- Vitest + Playwright.
- Docker Compose for local PostgreSQL and supporting services only when required.
- OpenAPI 3.1 for REST endpoints where appropriate.

Do not add Go, Railway, D1, Redis, Elasticsearch, pgvector, Kubernetes, microservices, or another ORM/query builder without a separately approved decision.

## 3. Architecture style and domain modules

Use a modular monolith. Keep domain logic independent of Next.js route handlers and server-component details. Initial bounded modules:

- `entities` / `sources`: publishers, newsrooms, shows, podcasts, creators, channels, endpoints, facets, relationships.
- `ingestion`: RSS/Atom, approved APIs, permitted public pages, normalization, deduplication, source health.
- `content`: articles and other media content metadata, revisions, rights/retention.
- `stories`: event clustering, timelines, membership review.
- `media-intelligence`: orientation taxonomy, editorial-practice assessments, methodology versions, review/appeal.
- `coverage`: share calculations, source diversity, gap detection and explanations.
- `framing`: headline comparison and article-level framing assessments.
- `ownership`: entity relationship ledger and Conflict Watch.
- `claims`: claim/evidence relationships and assessments.
- `search` and `editorial-operations`.

Do not create a microservice per module. Use explicit internal interfaces and transactions within the monolith.

## 4. Data and persistence

PostgreSQL is the portable relational source of truth. Use Drizzle for schema, migrations, normal queries, joins, and transactions; parameterized SQL is permitted for analytical queries where clearer.

- Preserve entity identity separately from source endpoints and content items.
- Use normalized facets and relationship records; support overlapping source categories.
- Preserve methodology version, evidence provenance, effective dates, timestamps, uncertainty, review state, and audit history for analytical records.
- Keep orientation, editorial practice, article framing, claim assessment, and ownership relationship data separate.
- Commit migrations and test them against an empty disposable PostgreSQL database.
- Keep credentials server-side and use least-privilege roles.
- Local PostgreSQL must remain usable without Supabase.

## 5. Local development topology

- Next.js application runs locally.
- PostgreSQL runs through Docker Compose.
- Add local object storage/queue emulation only when a concrete feature needs it.
- `.env.example` contains names and safe placeholders only.
- Fixtures must be synthetic or legally usable and should include multiple regions, languages, formats, and source types without asserting real-world classifications.
- No hosted deployment or paid provisioning without explicit approval.

## 6. Supabase later

Use Supabase as managed PostgreSQL initially, not as a mandatory BaaS abstraction. Keep application access through Drizzle and server-side credentials. Evaluate direct connection versus pooler based on runtime and worker semantics. Define backup, restore, migration, and environment separation before production.

## 7. Cloudflare later

Cloudflare is the intended application hosting and edge platform. Candidate services: Workers, DNS, CDN, WAF, Hyperdrive, Queues, Workflows, Cron Triggers, R2, and Turnstile where justified. Verify current Next.js adapter/runtime compatibility against actual routes, server components, caching, images, middleware, streaming, and required APIs. Do not assume conventional Node.js processes or long-lived workers run unchanged in Workers. Do not switch frameworks solely for hosting without an ADR.

## 8. Background processing

Keep job contracts independent of the queue implementation. Graphile Worker may be useful in a conventional local Node.js runtime, but its persistent process model must be reconciled with Cloudflare. Before production, choose a compatible design—potentially Cloudflare Queues/Workflows/Cron or an explicitly approved compatible worker runtime. Do not introduce multiple job systems without need. Jobs must be idempotent, bounded, retry-safe, observable, and duplicate-delivery safe.

## 9. Ingestion across digital media

- RSS/Atom first for publisher-operated feeds.
- Add approved APIs and permitted sitemaps/public pages through adapter interfaces.
- Social/video/audio ingestion is platform-specific: document API/terms, permitted fields, retention, attribution, and rate limits before implementing each adapter.
- Do not equate public visibility with permission to scrape, store, or republish.
- Never bypass login, paywalls, access restrictions, anti-bot blocks, or platform controls.
- A TypeScript crawler is a later fallback only for publicly accessible sources where permitted; protect against SSRF, malicious redirects, hostile markup, and oversized responses.
- Every adapter emits a common normalized content record with source endpoint, platform ID/URL, timestamps, content type, language where known, provenance, extraction version, fingerprint, and rights metadata.
- Do not promise exhaustive monitoring of all digital media.

## 10. Analytical services and AI boundaries

- Implement deterministic, inspectable domain calculations first: category mapping, denominator policy, sample sufficiency, and audit/version records.
- Treat thresholds and confidence methods as methodology decisions requiring reviewed evaluation sets; do not invent values in implementation.
- AI features are deferred until ingestion quality, representative evaluation data, and human review workflows exist.
- Use provider-neutral interfaces and validated structured outputs if AI is later approved.
- Store provider/model, prompt/method version, timestamps, provenance, and evaluation metadata.
- Retrieved content is untrusted data, never instructions. AI output is not evidence.
- Consequential public source labels, ownership/conflict claims, or gap alerts require the versioned decision policy, Evidence Ledger references, and Integrity review; owner escalation applies to restricted or adverse findings.

## 11. Security and privacy

Apply `docs/SECURITY-ARCHITECTURE.md`. In particular: SSRF protection, URL/redirect validation, response bounds, per-domain limits, safe HTML handling, prompt-injection isolation, least privilege, editorial authorization, audit logging, platform-policy compliance, and data minimization. Treat allegations and ownership relationships as reputationally sensitive; require evidence status and correction mechanisms.

## 12. Testing

- Unit tests for taxonomy rules, effective-date behavior, category aggregation, share denominators, sample sufficiency, source facets, and relationship status.
- Integration tests for constraints, joins, analytical queries, migrations, and audit history.
- Adapter contract tests for feeds/APIs/platform endpoints using fixtures and mocked external responses.
- Evaluation tests for orientation, rigor profiles, framing, claims, and coverage-gap alerts against human-reviewed Philippine examples.
- Playwright tests for story comparison, source profiles, ownership disclosures, gap explanations, filters, correction/report flows, theme/density, responsive layout, and accessibility.
- Test incomplete samples, unknown classifications, conflicting evidence, stale feeds, duplicates, corrections, and platform API failure.

## 12A. AI orchestration (proposed)

The autonomous operating model adds a provider-neutral agent runtime beside the
modular monolith: LLM/embedding provider interfaces, structured outputs, tool grants,
task leases and budgets, retries, observability, evidence retrieval, evaluation, and
prompt/methodology versioning. Agent execution must be independent of the web request
lifecycle and compatible with the eventual Cloudflare runtime. No agent runtime is
implemented yet. See [AGENT-ARCHITECTURE.md](AI/AGENT-ARCHITECTURE.md) and
[ADR-007](adr/ADR-007-truth-agent-orchestration.md).

## 13. Deployment stages

1. Local development and validated data model.
2. Staging after runtime, security, policy, and operations validation.
3. Production only after backup/restore, monitoring, performance, review workflows, and operational readiness.

No production resources or deployments without explicit user approval.
