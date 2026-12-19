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

# Milestone 4 Implementation Plan

## Initial audit

- Reviewed the product, methodology, data model, technical, security, UX, governance, operations, testing, and ADR documents.
- Baseline verification passed through `corepack pnpm`: format check, typecheck, lint, 23 unit tests, 3 Playwright tests, and production build.
- Existing analytical screens are placeholders. Coverage calculation currently accepts only pre-bucketed items, omits source counts and disclosure metadata, and always emits percentages without a sufficiency policy.
- Existing assessment storage is largely generic JSON; evidence relationships and correction history are not consistently relational. Story grouping currently provides a title-similarity helper but no comparison interface.
- `inspiration/` and `public/` are unrelated untracked directories and will remain untouched.

## Planned implementation

1. Add validated, normalized analytical domain contracts and synthetic fixtures shared by the coverage, story, framing, media landscape, ownership, and claim interfaces.
2. Implement disclosed coverage aggregation, explicit sample-sufficiency policy handling, evidence-linked analytical records, and coverage-gap evaluation that requires a methodology-defined baseline and thresholds.
3. Add relational schema/migration support for versioned orientation/practice/framing/gap/claim assessments and normalized ownership evidence without creating any real-world findings.
4. Replace placeholder routes with responsive, accessible interfaces, including story comparison, framing, coverage, landscape, ownership, and claim evidence views. Clearly mark all demo records synthetic.
5. Add focused unit, migration/database, and Playwright coverage; update README and this status document; rerun all required checks.

No sample threshold, coverage-gap baseline, public assessment, or real publisher/ownership relationship will be invented. Where an approved method is not configured, the interface will disclose that analysis is not evaluated rather than fabricate an alert or percentage.

# Milestone 4 Completion

## Implemented functionality

- Added normalized, fictional source, article, story, framing, ownership, and claim fixtures shared by the analytical interfaces. The fixtures are separate from persisted production records and use reserved `.example` URLs.
- Replaced the placeholder Media Landscape, Stories, Coverage, and Claims screens; added Framing and Ownership and Conflict Watch pages. Interfaces disclose synthetic data, expose evidence/status context, and support source filtering and pagination.
- Added a count-based Coverage Share calculation with numerator, denominator, article/source/publisher counts, time window, classification states, exclusions, bucket/category breakdown, completeness, and method version.
- Added policy-gated sample sufficiency and percentage display. Results remain count-based when no sufficiency policy is configured. Coverage-gap evaluation requires an explicit baseline, monitored source sets, threshold, time window, and methodology version; no unconfigured alert is emitted.
- Added distinct storage for versioned orientation, practice, framing, coverage-gap, ownership, and claim assessments; linked evidence and revisions; ownership relationship history; and claim-assessment evidence.
- Added `POST /api/claims/{claimId}/assessments`. It requires an authenticated user with editorial mutation permission, validates the request and existing evidence/methodology references, records evidence links transactionally, and creates a proposal in `under_review`.
- Expanded the OpenAPI contract for that endpoint, including its session-cookie requirement, path parameter, request schema, and response/error statuses.
- Updated the README to summarize the product and clarify that current analytical demonstrations are fictional.

## Database changes

- Added `drizzle/0003_milestone4_analytical_foundation.sql`, `drizzle/0004_milestone4_assessment_integrity.sql`, and `drizzle/0005_milestone4_claim_assessment_evidence.sql`, with matching Drizzle metadata snapshots.
- Added relational assessment, evidence, methodology, revision, review-status, and integrity structures. A fresh disposable PostgreSQL database migrated successfully through all migrations and contained 35 public tables.
- PostgreSQL reported notices that some generated foreign-key identifiers exceeded its 63-character identifier limit and were truncated; migrations completed successfully.

## Analytical methodology and limitations

- Coverage uses the three v3 aggregate buckets and preserves the underlying orientation category and mixed, unclassified, insufficient-evidence, and under-review states.
- The displayed coverage measure is an observed synthetic sample only. It is not a measure of national influence, audience reach, public opinion, or suppression.
- Sample thresholds, calibrated coverage-gap baselines, monitored-source sets, and alert thresholds remain unconfigured pending methodology review. No percentage or alert is shown without the corresponding policy.
- Framing observations compare supplied fictional headline, timing, quoted-voice, emphasis, and context records. Differences do not establish error, omission, or intent.
- Ownership records distinguish relationship types, evidence, and review states; they do not assert real-world ownership or editorial interference.
- Claim proposals remain under review and link evidence; no automatic true/false verdict is produced.

## Routes and operations

- Analytical interfaces: `/landscape`, `/stories`, `/coverage`, `/framing`, `/ownership`, and `/claims`.
- New mutation endpoint: `POST /api/claims/{claimId}/assessments`.
- Existing authentication, role authorization, and audit-event boundaries are reused. The analytical pages currently consume in-memory fictional fixtures; persisted analytical records are not yet exposed through paginated read APIs.

## Verification

- `corepack pnpm typecheck` passed.
- `corepack pnpm lint` passed.
- `corepack pnpm test` passed: 34 tests across 11 files.
- `corepack pnpm test:e2e` passed: 5 Chromium tests.
- `corepack pnpm build` passed and generated 23 static/dynamic application routes.
- Fresh disposable PostgreSQL migration passed with 35 public tables.
- `corepack pnpm format:check` passed after formatting generated Drizzle metadata and removing Playwright's temporary output.

## Security, performance, and outstanding work

- The new write endpoint enforces same-origin mutation checks and the existing session permission boundary, validates input with Zod, and uses parameterized Drizzle operations and a transaction for the assessment/evidence write.
- The interfaces currently render small in-memory synthetic datasets. Coverage aggregation is a single pass over supplied records with set/map-based uniqueness; production-scale database querying, pagination, and load/performance testing remain outstanding.
- This milestone is not a production security, legal, accessibility, or methodology certification. Existing authentication and SSRF limitations recorded in Milestone 3 remain open.
- Milestone 5 should establish reviewed methods and source sets, expose persisted analytical read APIs, implement authenticated human-review/correction interfaces, improve migration constraint naming, add database-backed analytical tests, and conduct security, legal, methodology, and accessibility reviews before real-world publication.

# Milestone 5 Completion — Philippine Source Directory

## Dataset audit and import

- Preserved `data/source-directory/Philippine News Sources Directory - Directory.csv` unchanged. SHA-256: `28d2c31400c890252a048f4134fbd2fd0b5cbd432b85ecaa0d69521f3abc9a23`.
- The CSV has 78 data rows: 76 named records and 2 blank rows. No duplicate names, website URLs, or feed URLs were found. The parser rejected 0 records.
- Missing values among the 76 records: website 4; candidate feed URL 54; social-presence notes 50; notes 73. Name, type, coverage/focus, feed-status claim, and verification note were populated on all named records.
- First import: 76 inserted, 0 updated, 0 skipped, 0 rejected; 22 candidate endpoints linked and 0 endpoint conflicts. Re-run: 0 inserted, 0 updated, 76 skipped, 0 rejected.
- 72 records have a website and 22 have a candidate feed URL. Sources without a feed remain registered.
- All imported endpoints remain inactive, unvalidated, and not terms-reviewed. CSV feed-status claims and verification notes are preserved as supplied.
- The database import and feed-verification runs were invoked locally with a null user actor because the local database has no provisioned administrator. Audit events identify `local_operator`; the authenticated API paths remain permission-protected.

### Directory distribution

The CSV source-type counts are: Regional 15; Official data agency 9; Broadsheet 7; Broadcast 5; Tabloid (Filipino) 3; Government wire 3; Radio 3; Alternative media 3; Broadsheet (business) 2; Radio (regional network) 2; Investigative / fact-check 2; Diaspora 2; International coverage 2; and one record each for Broadcast (state TV), Broadcast (state radio), Digital business news, Digital politics, Digital news (TV5/Philstar), Broadcast (cable), Digital-native / investigative, Investigative, Digital-native / fact-check, Fact-check consortium, Regional / digital-native, Media watchdog, Media group, Alternative media network, Regional / alternative, Aggregator / general, and Digital.

Type-derived roles are stored as unreviewed suggestions. There are 88 overlapping suggestions: regional/local publisher 19; news publisher 18; broadcast newsroom 9; official data/public-information agency 9; radio newsroom 6; alternative/grassroots media 5; investigative organization 4; fact-checking organization 4; government communications agency 3; state broadcaster 3; diaspora publication 2; other/unclassified 2; media watchdog 1; news aggregator 1; international news organization 2. These suggestions do not assign editorial orientation, rigor, ownership, affiliation, or credibility.

## Feed verification

All 22 candidate feeds were checked sequentially by the application. Each request checked `robots.txt` first, used the existing bounded SSRF-safe HTTP fetcher and persistent per-endpoint rate window, and recorded a verification attempt. No feed was fetched where robots policy disallowed it or could not be safely evaluated. No source was activated and no articles were ingested.

- Live RSS/Atom verified: 12.
- Blocked: 2 — Eagle News returned HTTP 403; the Philippine Information Agency robots request returned HTTP 403, so the feed request was not made.
- Robots disallowed: 3 — Journal Online (`/feed/`), Philippine Daily Inquirer (`/`), and Punto! Central Luzon (`/`).
- Temporarily unavailable: 3 — Northern Dispatch returned HTTP 429; SubicBayNews and Sunday Punch robots policies could not be safely evaluated, so their feed requests were not made.
- Invalid feed: 1 — Philnews.ph returned HTTP 200 but the response was not well-formed XML.
- Not found: 1 — Tempo returned HTTP 404.
- No application verification attempts were recorded for the 54 sources without candidate feed URLs. The nine CSV entries claiming a prior live test were not treated as application verification.

## Database, policy, and interface changes

- Added migrations `drizzle/0006_careful_arclight.sql` and `drizzle/0007_zippy_sabra.sql`. A clean disposable PostgreSQL database migrated through all migrations and contains 40 public tables; the local development database was also migrated.
- Added source-directory import-run and row provenance, overlapping source-role suggestions, evidence-backed role-review history, explicit feed-verification state and history, and a distinct content-role field.
- Source imports are transactional and idempotent. Re-imports update only the imported directory snapshot; they do not overwrite entity metadata, endpoint policy/activation, or human-reviewed role assignments.
- Added `GET /api/source-directory`, source record and verification-history reads, administrator/editor-protected import and feed verification, and reviewer/editor-protected evidence-backed role decisions. All mutations retain audit history.
- Added `/sources` and `/sources/[entryId]` interfaces with search, role/feed-state filtering, pagination, safe website/feed links, unverified-claim labels, application verification history, verified geography/language fields, and authorized verification/ingestion controls.
- Independent newsroom coverage now requires a reviewed eligible newsroom role and journalism/reporting content. Government communications, official-information, state-broadcaster, aggregator, and primary-information/republished items are excluded and disclosed as exclusions. Synthetic fixtures have an explicit fixture-only role state.
- Updated the OpenAPI contract, data-model and methodology documentation, README, and Playwright artifact ignores.

## Verification

- `corepack pnpm format:check` passed.
- `corepack pnpm typecheck` passed.
- `corepack pnpm lint` passed.
- `corepack pnpm test` passed: 44 tests; one PostgreSQL integration test is skipped unless `TEST_DATABASE_URL` is set.
- The source-import PostgreSQL integration test passed against the clean migrated database, covering idempotence, feedless records, preservation of reviewed entity/endpoint/role information, and audit records.
- `corepack pnpm test:e2e` passed: 6 Chromium tests, including source-registry navigation and unauthenticated mutation rejection.
- `corepack pnpm build` passed with the source-directory and role-review routes.
- Local source-directory API smoke check returned all 76 imported records.
- The source CSV checksum was rechecked after import and matched its original hash.

## Limitations and remaining decisions

- All imported source roles remain suggestions until a human reviewer records evidence and a rationale. No editorial orientations, editorial-practice profiles, ownership claims, or article truth assessments were imported or inferred.
- Language and geography remain unrecorded unless separately verified; CSV coverage/focus notes are not treated as verified geographic metadata.
- The source directory is not exhaustive. A feed verified once may later change, fail, or become restricted; verification is not a terms review or permission to ingest.
- No initial administrator account has been created. Use the local one-time bootstrap CLI before protected import or review operations.
- Feed connections now pin a validated DNS address and revalidate every redirect. Egress filtering and independent security review remain necessary; robots extensions listed in the security architecture are unsupported and fail closed.
- The local Compose PostgreSQL service now binds to loopback, uses SCRAM for TCP access, and uses a unique rotated local password. The ignored `.env` is mode `0600`; Docker-daemon access remains privileged.
- Persisted directory/source operations are implemented, but published real-world editorial analysis remains subject to source-by-source evidence review and separate security, legal, accessibility, and methodology review. No production-readiness claim is made.

# Milestone 5.1 — Security and Operational Readiness

## Implemented

- Feed and robots HTTP requests now reject unsafe schemes, URL credentials, malformed hosts, prohibited IPv4/IPv6 ranges, and IPv4-mapped IPv6. DNS results are validated as a complete set and the actual Undici connection lookup is pinned to a validated address while preserving the original hostname for TLS verification. Redirects are manual, limited to five, revalidated, and re-authorized for robots and rate limits on each feed hop.
- Added focused SSRF tests for reserved/private addresses, URL representations, DNS answer validation, pinned lookup, IPv6 address handling, redirect SSRF, per-hop policy checks, and redirect limits.
- Robots parsing now selects the longest applicable product-token group, combines equally specific groups, implements wildcard/end-anchor rules and longest-match/Allow-tie behavior, and fails closed on malformed or unsupported directives. HTTP 404 is treated as no published policy; blocked or unavailable policies do not permit feed retrieval.
- Added atomic PostgreSQL global and per-source hourly request reservations. Robots and feed requests, including redirects, share the same reservations.
- Added persistent idempotent jobs with per-source serialization, lease tokens, expiry recovery, attempt limits, retry/backoff, and authorization on the claim and execution routes. Successful content persistence and job completion are fenced in one transaction; a successful or failed run does not reactivate an endpoint.
- Added local-only one-time administrator bootstrap and password recovery CLIs. Bootstrap refuses when an administrator already exists; recovery revokes all active sessions and writes an audit event. No administrator account was created during this work.
- Added migration `drizzle/0008_chubby_silk_fever.sql` for persistent ingestion jobs and rate-limit windows, including migration of existing per-source rate windows.
- Rotated the local PostgreSQL role password without displaying it, set `.env` to mode `0600`, enabled SCRAM for TCP connections, and recreated the container without removing its data volume. The host port and active listener are loopback-only.
- Updated the README, security architecture, operations runbook, and this status document. No source was activated; no broad/live ingestion, deployment, production provisioning, commit, or push was performed.

## Verification

- `corepack pnpm format:check` — passed.
- `corepack pnpm typecheck` — passed.
- `corepack pnpm lint` — passed.
- `corepack pnpm test` — passed: 17 files, 69 tests, with PostgreSQL integration tests enabled against a fresh migrated disposable database.
- `corepack pnpm test:e2e` — passed: 8 Chromium tests, including unauthenticated rejection for every protected mutation route.
- `corepack pnpm build` — passed.
- All migrations, including `0008`, passed against a fresh disposable PostgreSQL database and the existing local database. The disposable database was removed after testing.
- PostgreSQL exposure check showed only `127.0.0.1:5432`; Compose publishes only `127.0.0.1:5432->5432`. SCRAM accepted the rotated password and rejected the former default credential. `.env` remained Git-ignored with mode `0600`.
- Both administrator CLI entry points loaded under Node 22 and rejected invalid input before database writes. No real administrator lifecycle was executed.
- `git diff --check` — passed. The existing local Next.js server returned HTTP 200 after the production build.

## Remaining limitations

- No initial administrator exists yet. An authorized local operator must run `corepack pnpm admin:bootstrap` in a trusted interactive terminal before protected administration is available. Recovery uses `corepack pnpm admin:reset-password`.
- No autonomous scheduler or worker is configured. The job contract is ready for a reviewed runner, but ingestion remains inactive.
- The application has no independent production security certification. The current CSP permits inline scripts/styles for the framework, and no external network-egress firewall policy is configured.
- The local database trusts Unix-socket connections inside the container; Docker-daemon access is privileged. Production secret management, network policy, backups/restoration, monitoring, incident response, MFA, and account-recovery governance remain open.
- Robots extensions and some nonstandard matching behavior remain unsupported and fail closed. Robots compliance is not legal or terms-of-service approval.
- Do not infer security or production readiness from successful tests/build. Human security, legal, source-policy, methodology, and accessibility reviews remain required before production deployment or real-source ingestion.

# Milestone 6 — Controlled Live Ingestion and News Story Formation

## Implemented

- Real RSS/Atom article persistence with publisher attribution, canonical URL, author, publication and retrieval timestamps, permitted excerpt, language, category, image URL, feed endpoint, acquisition method, fingerprint, ingestion run, external identifier, and provenance. Full article text is not stored.
- Duplicate handling that distinguishes exact duplicates, the same canonical article, updated feed entries (with a retained revision), near-duplicate titles, and separate reporting. Near duplicates are never merged automatically, and near-duplicate comparison is scoped to one publisher feed so identical cross-publisher headlines remain story candidates.
- Explainable story formation using distinctive-token containment and overlap, a 72-hour window, conflicting-number and proper-name-slot rejection, an 80-point automatic threshold, and a review band. Uncertain matches are recorded as candidates and do not become authoritative memberships.
- Manual story correction workflows for include, exclude, merge, split, and retitle, with story revisions, provenance, actor labels, and rationale. Article membership is unique per article.
- A shared ingestion execution service used by both the authenticated HTTP route and the local operator commands. It preserves robots checks, redirect revalidation, atomic global/source rate limits, leases, fencing, retries, and failure isolation. One failed publisher does not stop another.
- Collection-policy review records, activation history, and reviewer provenance. Ingestion requires an approved metadata-only policy review. Source activation is separate from registration and feed verification.
- Real article and story interfaces at `/articles`, `/articles/[articleId]`, `/stories`, and the ingestion operations interface at `/operations`, plus a real-data summary on the dashboard. Synthetic demonstration content remains clearly separated. The empty database state is handled.
- Local operator commands for source registration, policy review, approval/activation, feed verification, controlled ingestion, and state changes. They require an explicit local database, create no administrator account, and record `local_operator` provenance. `tsx` was declared as a direct development dependency so TypeScript path aliases resolve.

## Database

- Added migration `drizzle/0009_woozy_proudstar.sql`: article provenance and revision fields, run rejection counts, story method/origin/timestamps, membership review state, policy reviews, activation history, duplicate decisions, story match candidates, story revisions, and manual correction application fields.
- A fresh disposable PostgreSQL database migrated through all nine migrations; the existing local database was also migrated.

## Source policy review

- Reviewed official terms and robots policies for the live-verified candidates on 2026-12-19.
- **Rappler** explicitly prohibits automated access, indexing, storage, and aggregation without prior written consent. Recorded as prohibited/rejected.
- **The Philippine Star** and **Interaksyon** restrict reuse to personal non-commercial use and require prior written permission. Recorded as unclear/pending.
- **Davao Today** prohibits reproduction and republication and requires prior written permission for other uses. Recorded as unclear/pending.
- No official terms could be located for Abante, Current PH, Daily Tribune, Mindanao Times, MoneyClub PH, Panay News, or Visayan Daily Star, so they remain unclear and inactive.
- **Official Gazette of the Philippines** publishes an RSS feed at `https://www.officialgazette.gov.ph/feed/` (the trailing slash is significant) and robots allows it. It was live-verified (HTTP 200, valid RSS, 10 items), approved as a metadata-only government primary-source feed, and activated. It is not counted as independent newsroom coverage.
- **PIA** remains blocked by its robots policy. No other government source has a candidate feed.
- One source was activated and 10 real articles were ingested. All restricted commercial sources remain visible and labeled "Unavailable: Seeking Authorization".

## Live ingestion evidence

- First run (`m6-batch-1`): 10 feed entries seen, 10 articles persisted, 10 stories created, 0 rejected, 0 duplicates. Run `0af63523-a9fd-4fe3-8d59-d4455b440e45`.
- Repeated run (`m6-batch-2`): 10 entries seen, 0 new articles, 10 exact duplicates, 0 stories created. Run `7dc5ca1b-9844-4a87-a25a-8fd372a6078a`.
- The local database holds 10 articles from one publisher endpoint, 10 story memberships, and 10 exact-duplicate decisions. The `/api/articles` endpoint returned the same 10 records with source attribution and original links.
- This demonstrates real retrieval, persistence, attribution, repeated-run duplicate detection, and display. It does not demonstrate cross-publisher grouping on live data; that path is covered by PostgreSQL integration tests.

## Verification

- `corepack pnpm format:check` passed.
- `corepack pnpm typecheck` passed.
- `corepack pnpm lint` passed.
- `corepack pnpm test` passed with the PostgreSQL integration suites enabled against the fresh migrated database: article persistence, idempotent re-ingestion, updated-entry revisions, near-duplicate deferral, cross-publisher story grouping, transaction rollback, policy/activation gating, and source-state changes.
- `corepack pnpm test:e2e` passed: 12 Chromium tests, including real-article empty/populated states, source filtering, original article links, synthetic/live separation, and unauthenticated rejection for protected operations.
- `corepack pnpm build` passed.

## Limitations

- Only one primary-source government feed could be collected; no commercial newsroom was authorized, so cross-publisher live coverage and story grouping are not demonstrated with real data.
- The Official Gazette's policy pages returned HTTP 403, so government-work status is the documented basis rather than a publisher grant. Authorization for the restricted publishers remains required.
- Story grouping is deterministic title-based matching, not event identity. It requires human review and will produce false negatives and false positives.
- The local operator path is not a substitute for an authenticated multi-user review workflow. It requires explicit approval records and records null-user provenance.
- Content roles are not inferred from feeds, so primary-source and official records remain unclassified unless separately reviewed; they are not counted as independent newsroom coverage.
- No production scheduler, deployment, or production-readiness claim is part of this milestone.

# Milestone 6.1 — Synthetic Data Audit and Production Data Cleanup

## Audit and classification

- **Synthetic development fixtures (code only):** 5 fictional source profiles, 2 story fixtures, 9 article fixtures, 3 framing observations, 1 claim example, and 1 ownership illustration in `src/domain/media-intelligence.ts` and `src/domain/demo-data.ts`. All are fictional (`.example` domains, `demo-item-` identifiers) and are now in `src/fixtures/synthetic-media.ts` and `src/fixtures/synthetic-demo-data.ts`.
- **Hardcoded demonstration content:** dashboard metric cards and story/coverage panels, plus the Media Landscape, Coverage, Framing, Ownership, and Claim pages. These were production-facing fallbacks and have been removed from production routes.
- **Automated test fixtures:** deterministic RSS/Atom, CSV, story-matching, duplicate, and SSRF fixtures in `*.test.ts` files and PostgreSQL integration tests. Retained.
- **Placeholder requiring removal:** none beyond the demonstration fallbacks above.
- **Unknown provenance:** none found.
- **Real production data:** the imported Philippine source directory, the Official Gazette feed and articles, verification history, ingestion runs, policy reviews, and audit events. Retained.

## Database inventory and cleanup

- Non-empty tables before cleanup: 76 entities and directory entries, 88 suggested source roles, 23 source endpoints (22 directory candidates plus the Official Gazette feed), 10 real articles, 10 stories with 10 memberships and 10 revisions, 20 duplicate decisions, 2 ingestion runs and 2 jobs, 24 feed-verification attempts, 23 legacy and 24 persistent rate windows, 5 collection-policy reviews, 1 activation record, 33 audit events, and 2 import runs.
- Searches for `.example`/localhost URLs and fictional, synthetic, demo, mock, test, integration, dummy, or placeholder names returned **0 synthetic database records** across entities, articles, endpoints, and stories.
- **Records removed: 0.** No record was conclusively synthetic, so no destructive cleanup was run and no backup was required. The safe backup/rollback procedure is documented in `docs/OPERATIONS.md`.
- **Records preserved:** all of the above, including unreviewed or inactive source records. The original source CSV was not touched.

## Fixture and interface changes

- Split production schemas and taxonomy from fixture data. `src/domain/media-intelligence.ts` now contains only production schemas, labels, and bucket mappings.
- Added `src/fixtures/` for unmistakably fictional data and updated all importers.
- Production routes now show real records or empty states: `/`, `/stories`, `/landscape`, `/framing`, `/ownership`, `/claims`, and `/coverage`. Coverage uses persisted articles and discloses counts without percentages or invented classifications.
- Preserved demonstration views only under `/demo` (with `/demo/stories`), linked from empty states and documented in the README.

## Safeguards

- Synthetic fixtures are TypeScript values, never seeded into production tables.
- Article, story, source, and coverage queries read PostgreSQL only; no fixture module is imported by an API or analytics query.
- Government and official primary-source records remain distinguishable and are not counted as independent newsroom coverage.
- Human-curated and live-ingested records remain distinct in provenance fields.

## Verification

- `corepack pnpm format:check` passed.
- `corepack pnpm typecheck` passed.
- `corepack pnpm lint` passed.
- `corepack pnpm test` passed: 83 tests passed, 6 PostgreSQL integration tests skipped without `TEST_DATABASE_URL`.
- `corepack pnpm test:e2e` passed: 12 Chromium tests.
- `corepack pnpm build` passed, including the `/demo` routes.
- The local database was re-inspected after the changes: 10 Official Gazette articles and all 76 directory records remain intact.

## Remaining synthetic content

- `src/fixtures/` demonstration data, rendered only under `/demo`.
- Deterministic unit and integration test fixtures.
- No synthetic content remains in production-facing pages or database tables.
