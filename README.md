# Iluminar

Iluminar is a Philippine-focused news intelligence platform for understanding how stories are covered across media sources.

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
- **Media Landscape** — Explore source entities, formats, facets, ownership context, and methodology
- **Coverage Comparison** — Examine source diversity, coverage share, and observed coverage gaps
- **Framing Matrix** — Compare headlines, emphasis, quoted voices, context, and publication timing
- **Claim Analysis** — Link claims to traceable evidence and qualified assessment outcomes
- **Source Governance** — Preserve provenance, methodology versions, review history, and corrections

The platform intentionally distinguishes unclassified, mixed, insufficient-evidence, disputed, and under-review states.

## Availability

Iluminar is under active development. Initial versions use synthetic demonstration data and must not be interpreted as:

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

## Status

The repository includes a functional local application foundation, domain schema, RSS/Atom ingestion foundation, and initial domain APIs. Analytical thresholds and real-source classifications remain subject to open methodology decisions and review.

## Operations foundation

The current release foundation includes authenticated administrative operations, source validation and activation records, ingestion run monitoring, robots.txt and source-specific rate controls, human-review decisions, disputes, and audit event records.

No real source has been classified, and no production deployment or hosted authentication service is configured.
