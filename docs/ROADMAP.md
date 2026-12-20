# Roadmap — Iluminar

The roadmap sequences product trust and data quality before automated analysis. It is not permission to skip review gates.

## Phase 0 — Repository and requirements assessment

- Inspect repository, scripts, dependencies, Git status, and existing work.
- Reconcile implementation with PRD, methodology, data model, and architecture.
- Identify product/legal/technical decisions that block implementation.
- Do not overwrite existing work.

## Phase 1 — Local engineering and design foundation

- Pin supported Node.js LTS and pnpm.
- Configure Next.js, strict TypeScript, Tailwind v4, daisyUI v5 after compatibility checks.
- Establish lint, formatting, typecheck, unit/integration tests, and CI.
- Add Docker Compose PostgreSQL, Drizzle, and initial migrations.
- Implement semantic design tokens, responsive shell, System/Light/Dark, Compact/Comfortable/Spacious.

## Phase 2 — Entity, source, and provenance foundation

- Model organizations, publishers, newsrooms, programs, creators, channels, source endpoints, overlapping facets, and entity relationships.
- Define source registry, platform/format metadata, geographic focus, language, content mode, rights and policy review.
- Establish evidence provenance, methodology versions, audit events, corrections, and assessment status.

## Phase 3 — Publisher web ingestion and discovery

- RSS/Atom first; source health and polling.
- Normalize metadata, canonical URLs, timestamps, language, content type, fingerprints, deduplication.
- Search and content detail pages.
- Add permitted sitemaps/public pages only where necessary and compliant.

## Phase 4 — Story Intelligence and Coverage Share

- Explainable story clustering and manual correction.
- Story timelines and cross-source coverage comparison.
- Implement transparent share calculations, unique item/source counts, unknown category handling, sample warnings, and five-category drill-down.
- Validate calculations with fixtures before public percentages.

## Phase 5 — Philippine Media Landscape

- Establish human-reviewed source research protocol and representative evaluation set.
- Implement five-category Philippine orientation assessments with time scope, issue dependence, evidence/counterevidence, confidence, and appeal.
- Implement separate editorial-practice profile dimensions and labels.
- Populate no real-source classifications until evidence is verified and reviewed.

## Phase 6 — Ownership Ledger and Conflict Watch

- Model verified, attributed, disputed, alleged, and historical relationships.
- Add source-backed ownership and affiliation profiles.
- Add contextual Conflict Watch disclosures with false-positive and dispute handling.
- Complete legal/reputational review before public rollout.

## Phase 7 — Coverage Gap Alerts and Framing Matrix

- Calibrate alert methods against reviewed cases; define sample sufficiency and baselines.
- Implement Establishment, Mainstream, and Cross-Spectrum Coverage Gap alerts with caveats.
- Implement comparable-event headline/framing matrix with evidence spans and human correction.
- Do not infer intentional suppression or deception from gaps or framing differences.

## Phase 8 — Claim Analysis and expanded media adapters

- Claim/evidence records and supporting/contradicting/qualifying/inconclusive states.
- Add approved APIs and platform-specific audio/video/social adapters after policy review.
- Distinguish reporting, opinion, reaction, repost, interview, and clip content.
- Expand regional and Philippine-language coverage based on source availability and evaluation capacity.

## Phase 9 — Quality, accessibility, and MVP hardening

- Security, privacy, copyright/retention, accessibility, performance, and operational review.
- Human evaluation of classification, framing, claim, and gap precision.
- User testing and correction/appeal operations.
- Monitoring, backup/restore, incident response, and source health runbooks.

## Phase 10 — Hosted deployment readiness

- Validate current Cloudflare Next.js adapter/runtime compatibility.
- Decide compatible background execution model.
- Configure Supabase hosted PostgreSQL and Cloudflare connectivity only after approval.
- Test migrations, backups, restore, secrets, observability, and rollback.
- Staging and production require separate explicit approvals.

# Autonomous roadmap (supersedes the human-operated Milestone 7.5 direction)

The authoritative dependency-ordered roadmap with objectives, scopes, dependencies,
database/API/UI implications, agent capabilities, security, testing, acceptance criteria,
and exclusions is in [docs/AI/AUTONOMOUS-ROADMAP.md](AI/AUTONOMOUS-ROADMAP.md).
Milestone 7.5 in its previous human-operated form remains superseded.
