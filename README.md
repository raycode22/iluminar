# Iluminar

Iluminar is an AI-autonomous Philippine news intelligence, evidence investigation, and media-comparison platform for understanding how stories are covered across media sources. The owner is the sole human orchestrator; the autonomous operating model is documented in [docs/AI](docs/AI/AUTONOMOUS-OPERATING-MODEL.md).

It brings source discovery, cross-source comparison, coverage analysis, ownership context, and claim evidence into a structured, transparent research experience.

## Purpose

Iluminar helps users:

- Discover developing Philippine stories
- Compare reporting across publishers, newsrooms, broadcasters, regional media, and digital creators
- Understand source formats, geographic focus, languages, and content modes
- Inspect article framing and source diversity
- Review ownership and institutional relationships with provenance
- Examine factual claims alongside supporting, contradicting, and inconclusive evidence

Iluminar is designed as an analytical research platform, not a replacement for original reporting.

## Editorial principles

- Philippine media context comes before imported political classifications
- Editorial orientation, editorial practice, article framing, claim assessment, and ownership remain separate
- Evidence and uncertainty are visible
- Coverage gaps describe observed disparities, not censorship or intent
- Conflict disclosures describe documented relationships, not interference or misconduct
- AI-generated analysis is not treated as evidence
- Consequential classifications require sourced evidence and human review

## Core capabilities

- **Story Intelligence** — Discover story clusters, timelines, source coverage, and updates
- **Source Registry** — Browse a Philippine source directory while distinguishing supplied notes, suggested roles, and application-verified feed status
- **Media Landscape** — Explore source entities, formats, facets, ownership context, and methodology
- **Coverage Comparison** — Examine source diversity, coverage share, and observed coverage gaps
- **Framing Matrix** — Compare headlines, emphasis, quoted voices, context, and publication timing
- **Claim Analysis** — Link claims to traceable evidence and qualified assessment outcomes
- **Source Governance** — Preserve provenance, methodology versions, review history, and corrections

The platform intentionally distinguishes unclassified, mixed, insufficient-evidence, disputed, and under-review states.

## Availability

Iluminar is under active development. Analytical demonstrations use fictional data. The source directory is a non-exhaustive research inventory; its supplied descriptions and feed-status claims are not independent verification. Neither should be interpreted as:

- A complete map of Philippine media
- A definitive source classification
- A finding of ownership or institutional affiliation
- A factual or reliability verdict
- Evidence of suppression, coordination, or media bias

## Documentation

Product and technical authority is maintained in the repository documentation:

- [Product requirements](docs/PRD.md)
- [Media intelligence methodology](docs/MEDIA-INTELLIGENCE-METHODOLOGY.md)
- [Technical architecture](docs/TECHNICAL-ARCHITECTURE.md)
- [Data model](docs/DATA-MODEL.md)
- [UX and design system](docs/UX-UI-DESIGN-SYSTEM.md)
- [Security architecture](docs/SECURITY-ARCHITECTURE.md)
- [Development governance](docs/DEVELOPMENT-GOVERNANCE.md)

## Governance

Iluminar follows documented evidence, provenance, methodology, human-review, correction, and dispute processes.

Published assessments must retain scope, effective dates, source evidence, confidence, review status, and methodology versions. Any real-world publisher or relationship classification requires independently sourced evidence and human approval.

## Current status

The application includes real-article and story interfaces backed by persisted feed records, plus the media landscape, framing, coverage, ownership, and claim evidence interfaces. Source management, collection-policy review, feed verification, and lease-fenced ingestion operations are implemented. Analytical demonstrations use fictional data and are visibly separated from real records; they are available only at the explicitly labeled `/demo` route. No real publisher classifications, ownership findings, claim verdicts, or coverage-gap alerts are presented as established facts. No production deployment is configured.

## Local development and operations

Use Node.js 22 and pnpm. Copy `.env.example` to the ignored `.env`, generate a unique local database password (for example, `openssl rand -hex 32`), and set it as `POSTGRES_PASSWORD` and in `DATABASE_URL`. Keep `.env` readable only by your user (`chmod 600 .env`) and never reuse a production credential. The Compose service publishes PostgreSQL only on `127.0.0.1`, requires SCRAM authentication for TCP connections, and keeps its data in the named `iluminar-postgres` volume.

Start the local database and apply migrations with:

```sh
corepack pnpm install
docker compose up -d postgres
corepack pnpm db:migrate
```

Set `TEST_DATABASE_URL` to a separate disposable PostgreSQL database when running database integration tests. Never point destructive test setup at a database containing data you need.

The first administrator is provisioned only from an interactive local terminal:

```sh
corepack pnpm admin:bootstrap
```

The command prompts for an email, display name, and a password of at least 12 characters; password input is hidden. Bootstrap fails if an administrator already exists. Recover an existing administrator with `corepack pnpm admin:reset-password`; this also revokes all of that account’s active sessions. Both operations write audit events and require direct access to the configured database. There is no public initial-registration endpoint.

Ingestion jobs are persisted and can be safely claimed through the authorized `POST /api/ingestion/due` contract. The repository does not configure an autonomous scheduler or worker. Endpoints remain inactive unless separately reviewed and activated; do not start broad or live ingestion without explicit source-policy review.

Sources whose collection policy is unclear or restrictive remain registered and visible in the source registry as "Unavailable: Seeking Authorization". They are not collected. Local operator commands (`operator:review-source-policy`, `operator:approve-source`, `operator:ingest-source`) exist for an explicitly authorized local review workflow; they create no administrator account and record their local provenance.

## Synthetic data policy

- Production-facing pages and queries use persisted records only. When no data exists they show an empty state rather than invented statistics, classifications, or percentages.
- Synthetic publishers, articles, stories, framing observations, ownership illustrations, and claim examples live in `src/fixtures/` and are labeled as fictional. Their identifiers use `demo-`/`.example` conventions and they are never inserted into the database.
- Demonstration interfaces are available only under `/demo`. They are not counted in article, story, source, or coverage counts.
- Deterministic automated fixtures live alongside their tests (`*.test.ts`) and in PostgreSQL integration tests that run against a disposable database.
- No command seeds fictional records into production tables.

## Publisher authorization

Publisher permission is a human-governed process documented in
[the onboarding procedure](docs/onboarding/PUBLISHER-ONBOARDING.md). Registered,
technically verified, authorized, and actively collecting are separate states.
The operator workflow is at `/operations/onboarding`; correspondence records are
private, RBAC-protected, and never returned by the public source-directory API.
The application does not contact publishers or send requests on your behalf.

External news API providers (NewsAPI.org, FreeNewsAPI.io, NewsData.io) are optional
adapters feeding the same article pipeline as RSS/Atom. Their credentials come only
from the local environment; the provider capability matrix and free-tier limits are
documented in [Provider ingestion](docs/PROVIDER-INGESTION.md).
