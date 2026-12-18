# Iluminar

Iluminar is an original Philippine news intelligence and media-framing platform, inspired by the story-comparison approach of Ground News but designed around the Philippines' political, institutional, regional, ownership, and digital-media landscape. It compares how stories are covered across Philippine publishers and digital voices; it does not simply copy a Western left/center/right scale or reproduce another platform's terminology.

This package is a product, architecture, and development handoff—not an implemented application. A documented feature is not complete until implemented, tested, and reviewed.

## Product in one sentence

**Iluminar helps people understand what Philippine media are covering, how different sources frame the same events, whose interests and relationships may matter, where coverage is missing across media segments, and what evidence supports or challenges factual claims.**

## Product pillars

1. **Philippine Media Landscape** — source profiles, local editorial-orientation framework, editorial-practice assessment, ownership and institutional relationships.
2. **Story Intelligence** — story discovery, clustering, timelines, source diversity, and cross-medium coverage.
3. **Coverage Share & Coverage Gaps** — transparent distribution of coverage and evidence-based alerts for meaningful differences in attention.
4. **Headline & Framing Matrix** — side-by-side article comparison with traceable language, sources, emphasis, and context.
5. **Patronage & Ownership Ledger / Conflict Watch** — documented ownership and relationships, with contextual alerts rather than unsupported accusations.
6. **Claim Analysis** — factual claims connected to supporting, contradicting, or inconclusive evidence.

## Core analytical separation

Never collapse these into one score:

- **Editorial orientation:** a revisable, evidence-backed description of a source's recurring political/editorial tendencies in Philippine context.
- **Editorial practice and rigor:** sourcing, transparency, corrections, verification, and separation of reporting from opinion.
- **Article framing:** how one specific item presents one event.
- **Claim assessment:** what evidence supports or challenges one specific factual claim.
- **Ownership and relationships:** documented legal, corporate, political, religious, state, or institutional connections.

A source may be rigorous and partisan, critical of an administration on one issue and supportive on another, or have different practices across a newsroom, show, channel, or creator account. Classifications are not permanent identities or proof of motive.

## Technology baseline

- Strict TypeScript, supported Node.js LTS, pnpm.
- React + Next.js App Router.
- Tailwind CSS v4 + daisyUI v5, subject to compatibility and accessibility checks.
- PostgreSQL + Drizzle ORM/Drizzle Kit + Zod.
- Vitest + Playwright; Docker Compose for local PostgreSQL.
- Supabase as a later hosted PostgreSQL provider; Cloudflare as the intended eventual hosting/edge platform, subject to runtime validation.
- RSS/Atom first; permitted public APIs, sitemaps, and public pages as additional adapters; a TypeScript crawler only when justified.

No Go, Railway, D1, microservices, or additional infrastructure in the current baseline.

## Start here

1. Read `AGENTS.md` and `.github/copilot-instructions.md`.
2. Read `docs/PRD.md`, `docs/MEDIA-INTELLIGENCE-METHODOLOGY.md`, `docs/TECHNICAL-ARCHITECTURE.md`, and `docs/DATA-MODEL.md`.
3. Read `docs/DEVELOPMENT-GOVERNANCE.md` before GitHub publication.
4. Read `docs/COPILOT-START-HERE.md`.
5. Inspect the actual repository, existing implementation, package scripts, and `git status` before changing anything.

## Authority and scope

- `docs/PRD.md` is authoritative for product requirements.
- `docs/MEDIA-INTELLIGENCE-METHODOLOGY.md` defines the analytical concepts, taxonomy, and safeguards referenced by the PRD.
- `docs/TECHNICAL-ARCHITECTURE.md` is authoritative for technical architecture.
- `docs/DATA-MODEL.md` is a conceptual data outline, not a migration-ready schema.
- Supporting documents must not silently create competing requirements. Record material architectural decisions as ADRs.

## Non-negotiable boundaries

- Develop locally first. Do not deploy, provision hosted resources, or incur costs without explicit approval.
- PostgreSQL remains the portable relational source of truth. Supabase is a future hosted Postgres provider, not a required BaaS abstraction.
- Cloudflare is the intended eventual hosting/edge platform; validate current Next.js/runtime and background-job compatibility before selecting production details.
- Do not use one aggregator as the sole source. Prefer publisher RSS/Atom and other permitted first-party/public sources.
- Do not bypass access controls, paywalls, authentication, blocks, or publisher restrictions. Respect terms, robots policies, rate limits, copyright, and applicable law.
- Prefer metadata, links, and legally permitted short excerpts. Do not republish full articles without a documented legal basis and permission where required.
- Do not imply that missing coverage proves suppression or intent.
- AI output is an analytical aid, never evidence. Preserve provenance, uncertainty, method versions, review status, and corrections.
- Preserve the repository's authorship/publication integrity rules and mandatory third-party legal notices.

## Repository authorship policy

AI systems and agents must not identify themselves as authors, co-authors, contributors, maintainers, sponsors, or credited participants in repository content or GitHub publication metadata. This does not authorize falsifying a human identity, forging signatures, or claiming human review/approval that did not occur. Human maintainers review and publish under their own authorized accounts. Preserve mandatory third-party notices and license terms. See `docs/DEVELOPMENT-GOVERNANCE.md`.

## Local development

Requirements:

- Node.js 22
- pnpm 10
- Docker with Docker Compose

Start the local database:

```bash
cp .env.example .env
docker compose up -d postgres
pnpm db:migrate
pnpm dev
```

Open `http://localhost:3000`.

Verification commands:

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm build
```

The initial application uses synthetic demonstration data. It does not provide real publisher classifications, ownership findings, factual assessments, or calibrated coverage-gap thresholds.

## Milestone 2 API foundation

The local API exposes read-only entity, content-item, story, and source-endpoint records plus RSS/Atom ingestion operations. The OpenAPI summary is available at `/api/openapi.json`.

Editorial mutations require `ILUMINAR_EDITOR_KEY` to be set to at least 16 characters. Send it as `X-Iluminar-Editor-Key`. Until a reviewed authentication and authorization model is implemented, mutation endpoints intentionally return HTTP 503 when the key is not configured and HTTP 401 for an invalid key.
