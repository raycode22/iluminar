# Iluminar Project Status

## Completed in the first milestone

- Next.js App Router, strict TypeScript, Tailwind CSS v4, daisyUI v5, ESLint, and Prettier foundation.
- Zod environment-variable validation and server-side Drizzle configuration.
- Docker Compose PostgreSQL configuration.
- Initial Drizzle schema and migration for entities, source endpoints, overlapping source facets, relationships, content items, story clusters, and methodology versions.
- System/Light/Dark appearance preference with flash prevention and local persistence.
- Compact/Comfortable/Spacious density preference with local persistence.
- Responsive application shell and synthetic dashboard.
- Initial synthetic route surfaces for Stories, Media Landscape, Coverage, and Claims.
- Application-wide error and not-found states.
- Vitest and Playwright configuration.
- Unit coverage for unknown-category and empty-sample behavior.

## Verification run

- `pnpm format:check` passed.
- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed with 2 unit tests.
- `pnpm test:e2e` passed with 2 Chromium tests.
- `pnpm build` passed and generated 6 static application routes.
- `docker compose up -d postgres` passed and PostgreSQL became ready.
- `pnpm db:migrate` passed against the local PostgreSQL service.

## Known limitations

- No real source registry or real-source assessment is populated.
- No ingestion adapters or background jobs are implemented.
- Coverage Share thresholds and gap-alert baselines remain open methodology decisions.
- Claims, framing, ownership, and editorial practice workflows are not implemented.
- Authentication and authorization are not implemented.
- Cloudflare and Supabase resources are not configured or deployed.

## Remaining work

- Apply and integration-test the migration against disposable PostgreSQL.
- Expand domain and database tests.
- Implement data-access boundaries and source registry workflows.
- Implement RSS/Atom ingestion contracts after policy review.
- Implement story clustering and coverage calculations only with approved thresholds.
- Complete editorial, ownership, framing, and claims review workflows.

# Milestone 2 Status

## Implemented

- Added normalized domain foundations for ingestion runs, content revisions, evidence, claims, claim/evidence relations, story corrections, and analytical assessments.
- Added the eight analytical-dimension enum and the three analytical-layer enum while keeping them separate from source orientation, ownership, framing, and claim verdict fields.
- Added controlled RSS/Atom parsing for RSS 2.0 and Atom.
- Added canonical URL normalization, tracking-parameter removal, fragment removal, content fingerprints, and near-duplicate title similarity helpers.
- Added bounded, retryable feed fetching with timeout, response-size, content-type, redirect, DNS/private-address, and user-agent controls.
- Added source-specific poll intervals and ingestion-run retry/error history.
- Added server-side Zod validation and paginated entities, content-item, story, and source-endpoint endpoints.
- Added an editorial mutation authorization boundary using `ILUMINAR_EDITOR_KEY`; mutations remain unavailable until the key is configured.
- Added manual story-cluster correction records with rationale, method version, confidence, evidence references, and review state.
- Added an OpenAPI 3.1 JSON description at `/api/openapi.json`.

## Database changes

- Generated and applied `drizzle/0001_rapid_otto_octavius.sql`.
- Added `ingestion_runs`, `content_item_revisions`, `evidence_items`, `claims`, `claim_evidence`, `story_cluster_corrections`, and `analytical_assessments`.
- Added RSS/Atom endpoint poll and policy fields.
- Verified migrations against a fresh disposable database: 16 public tables.

## New API endpoints

- `GET /api/entities`
- `POST /api/entities`
- `GET /api/content-items`
- `GET /api/stories`
- `POST /api/stories/{storyId}/correction`
- `GET /api/ingestion/sources`
- `POST /api/ingestion/sources`
- `POST /api/ingestion/run/{endpointId}`
- `GET /api/openapi.json`

## Milestone 2 verification

- `pnpm format:check` passed.
- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 12 tests across 5 files.
- `pnpm test:e2e` passed: 2 Chromium tests.
- `pnpm build` passed with 13 generated/static/dynamic routes.
- Clean-database migration passed against `iluminar_m2_clean`.
- API smoke checks passed: OpenAPI, entities, content items, stories, and sources returned HTTP 200; unauthenticated mutation returned HTTP 503 as designed.

## Known limitations

- RSS/Atom fetching is implemented, but no real source list or real source ingestion is enabled.
- Story grouping helpers prepare duplicate/near-duplicate handling but do not create clusters automatically or invent clustering thresholds.
- No public publisher orientation, editorial-practice, ownership, framing, or claim assessment is populated.
- Conflict Watch and coverage-gap calculations remain deferred pending approved methods and evaluation data.
- Authentication, roles, editorial accounts, session management, CSRF controls for browser mutations, audit actors, and public correction workflows require a later approved implementation.
- Feed discovery, robots.txt enforcement, platform-policy review, and persistent domain rate-limit state remain outstanding ingestion work.
- SSRF defenses require follow-up DNS rebinding review and production-grade proxy/network controls.
- No hosted deployment or production readiness claim is made.

# Milestone 3 Status

## Implemented functionality

- Added local database-backed user accounts, password hashes, secure random sessions, session expiration, and revocation.
- Added role-based authorization for administrators, editors, reviewers, analysts, and read-only users.
- Replaced server-key mutation authorization with authenticated session and permission checks.
- Added login failure throttling, HttpOnly/Strict/SameSite session cookies, production Secure cookies, origin validation, and server-side audit event logging.
- Added administrator-only user provisioning and administrator audit-log retrieval.
- Added source metadata for language, geographic coverage, source-type facets, media-format facets, validation status, activation, deactivation, and feed format.
- Added source review history with reviewer, prior/next status, rationale, evidence references, method version, and timestamps.
- Added review decisions and dispute submission/resolution workflows with evidence references and audit trails.
- Added persistent hourly ingestion rate windows derived from source poll intervals.
- Added robots.txt evaluation, including allow/disallow handling and fail-closed behavior when policy cannot be evaluated safely.
- Added hosting-independent due-source schedule contracts for an external or future queue/worker runner.
- Added source activation, validation, and deactivation operations.
- Extended OpenAPI documentation for authentication, administration, source operations, review, dispute, and scheduling APIs.

## Database changes

- Generated `drizzle/0002_sturdy_jetstream.sql`.
- Added `users`, `sessions`, `login_attempts`, `audit_events`, `source_review_history`, `review_decisions`, `disputes`, and `ingestion_rate_windows`.
- Extended `source_endpoints` with validation status, activation state, feed format, language, geographic coverage, source facets, and media facets.
- Clean migration against a fresh PostgreSQL database created 24 public tables.

## Authentication and authorization design

- Passwords use salted Node.js `scrypt` hashes.
- Session tokens are cryptographically random and stored only as SHA-256 hashes.
- Sessions expire after eight hours and can be revoked.
- Login attempts are throttled by email and 15-minute window.
- Mutations require session authentication and least-privilege permissions.
- Browser mutations require same-origin checks in production.
- The initial provider is database-backed and provider-neutral; no external identity provider or hosted auth service is assumed.

## Ingestion policy enforcement

- Only HTTP/HTTPS source URLs with reviewed terms may run.
- Private and link-local addresses are blocked for feed and robots requests.
- Redirects, response sizes, timeout limits, content types, and source poll intervals are enforced.
- Robots.txt is evaluated before feed fetching.
- When robots.txt is unavailable or cannot be evaluated, ingestion is fail-closed rather than bypassed.
- Due-source scheduling is independent of Next.js and Cloudflare runtime details.

## Verification

- `pnpm format:check` passed.
- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 23 tests across 9 test files.
- `pnpm test:e2e` passed: 3 Chromium tests.
- `pnpm build` passed with 21 static/dynamic routes.
- Clean migration against `iluminar_m3_clean` passed with 24 public tables.

## Security limitations

- This milestone does not provide a production authentication or session hardening review.
- Password reset, email verification, MFA, account lockout policy, session revocation UI, and refresh-token rotation remain future work.
- There is no CSRF token for non-browser API clients, but production browser mutations use Origin/Host checks and Strict cookies.
- Persistent login throttling is implemented, but distributed proxy trust and IP reputation controls remain unresolved.
- SSRF protections require DNS rebinding and production network validation review.
- No deployment, secret rotation, backup/restore, monitoring, or incident response baseline is claimed complete.

## Remaining decisions

- Choose and approve the long-term authentication provider or keep the local database-backed baseline.
- Define account lifecycle, password reset, MFA, session recovery, and administrator provisioning workflows.
- Approve source inclusion, robots interpretation, request limits, failure thresholds, and source health alerts.
- Approve human review panels and methodology versions for real-world classifications.
- Select the production job runner after Cloudflare runtime compatibility is validated.
