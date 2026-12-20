# Iluminar

Iluminar is an AI-autonomous Philippine news intelligence, evidence investigation, and media-comparison platform. It is being built to continuously gather, investigate, verify, contextualize, and compare information about Philippine news and current affairs, with traceable evidence behind every consequential assessment.

The owner is the sole human developer and strategic orchestrator. Specialized AI agents perform routine research, verification, analysis, and operational administration under versioned policy; the owner governs direction, security, budgets, infrastructure, and restricted actions. The operating model is documented in [docs/AI](docs/AI/AUTONOMOUS-OPERATING-MODEL.md).

The platform does not equate the most frequently repeated narrative with truth. It aims to make visible what happened, what is currently known, which claims are supported or contradicted, what remains uncertain, and how publishers differ in their reporting.

## Purpose

Iluminar helps users:

- Discover developing Philippine stories
- Compare reporting across publishers, newsrooms, broadcasters, regional media, and digital creators
- Understand source formats, geographic focus, languages, and content modes
- Inspect article framing and source diversity
- Review ownership and institutional relationships with provenance
- Examine factual claims alongside supporting, contradicting, and inconclusive evidence

Iluminar is designed as an analytical research platform, not a replacement for original reporting.

## Operating principles

- Philippine media context comes before imported political classifications
- Publisher editorial orientation, editorial practice, article framing, claim assessment, and ownership remain separate dimensions
- Evidence, provenance, and uncertainty are visible; AI output is never treated as evidence by itself
- Coverage gaps describe observed disparities, not censorship or intent
- Conflict disclosures describe documented relationships, not interference or misconduct
- Consequential assessments follow a versioned decision policy with independent evidence groups, integrity review, and preserved revision history
- Agents are bounded by scoped tools, budgets, and policies; externally consequential actions remain restricted
- Publisher and provider restrictions, robots policies, and access controls are respected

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

- [Autonomous operating model](docs/AI/AUTONOMOUS-OPERATING-MODEL.md)
- [Agent architecture](docs/AI/AGENT-ARCHITECTURE.md)
- [Autonomous roadmap](docs/AI/AUTONOMOUS-ROADMAP.md)
- [Product requirements](docs/PRD.md)
- [Media intelligence methodology](docs/MEDIA-INTELLIGENCE-METHODOLOGY.md)
- [Technical architecture](docs/TECHNICAL-ARCHITECTURE.md)
- [Data model](docs/DATA-MODEL.md)
- [UX and design system](docs/UX-UI-DESIGN-SYSTEM.md)
- [Security architecture](docs/SECURITY-ARCHITECTURE.md)
- [Development governance](docs/DEVELOPMENT-GOVERNANCE.md)

## Governance

Iluminar follows documented evidence, provenance, methodology, correction, and dispute processes. Consequential decisions are made by evaluated agents under a versioned decision policy; the owner controls strategy, security, budgets, and restricted operations.

Published assessments retain scope, effective dates, source evidence, uncertainty dimensions, review status, and methodology versions. Agent identities are separate from human identities and never inherit the owner's permissions. See [Development governance](docs/DEVELOPMENT-GOVERNANCE.md) and [AI governance](docs/AI/AUTONOMOUS-OPERATING-MODEL.md).

## Current status

The application includes real-article and story interfaces backed by persisted feed records, plus the media landscape, framing, coverage, ownership, and claim evidence interfaces. Source management, collection-policy review, feed verification, and lease-fenced ingestion operations are implemented. Analytical demonstrations use fictional data and are visibly separated from real records; they are available only at the explicitly labeled `/demo` route. No real publisher classifications, ownership findings, claim verdicts, or coverage-gap alerts are presented as established facts. No production deployment is configured.

## Getting started

Iluminar runs locally with Node.js 22 and pnpm. Install dependencies, copy
`.env.example` to the ignored `.env` with your own local database password, start
PostgreSQL with Docker Compose, apply migrations, then run `corepack pnpm dev` and
open http://127.0.0.1:3000.

If you are a developer, read the [Developer Guide](docs/DEVELOPERS.md). It covers
the project layout, commands, testing, data collection rules, and where each topic
is documented in depth.

## Synthetic data policy

- Production-facing pages and queries use persisted records only. When no data exists they show an empty state rather than invented statistics, classifications, or percentages.
- Synthetic publishers, articles, stories, framing observations, ownership illustrations, and claim examples live in `src/fixtures/` and are labeled as fictional. Their identifiers use `demo-`/`.example` conventions and they are never inserted into the database.
- Demonstration interfaces are available only under `/demo`. They are not counted in article, story, source, or coverage counts.
- Deterministic automated fixtures live alongside their tests (`*.test.ts`) and in PostgreSQL integration tests that run against a disposable database.
- No command seeds fictional records into production tables.

## Publisher authorization

Publisher permission is an owner-governed process documented in
[the onboarding procedure](docs/onboarding/PUBLISHER-ONBOARDING.md). Registered,
technically verified, authorized, and actively collecting are separate states.
The operator workflow is at `/operations/onboarding`; correspondence records are
private, RBAC-protected, and never returned by the public source-directory API.
The application does not contact publishers or send requests on your behalf.

External news API providers (NewsAPI.org, FreeNewsAPI.io, NewsData.io) are optional
adapters feeding the same article pipeline as RSS/Atom. Their credentials come only
from the local environment; the provider capability matrix and free-tier limits are
documented in [Provider ingestion](docs/PROVIDER-INGESTION.md).
