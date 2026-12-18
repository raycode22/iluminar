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
