# Data Model — Iluminar (Conceptual)

This is a domain outline, not a final schema. Translate it into normalized PostgreSQL tables and reviewed Drizzle migrations only after inspecting the existing repository. Avoid premature over-modeling; preserve the separations below from the start.

## 1. Source identity and distribution

- `entities`: canonical identity for an organization, publisher, newsroom, show, podcast, creator, channel, account, public agency, company, political actor, or institution. Include entity type, canonical name, aliases, status, and metadata.
- `entity_relationships`: typed, dated relationships between entities (ownership, parent/subsidiary, control, affiliation, board/management, funding, political/religious/state relationship, historical/disputed association). Include evidence and verification state.
- `source_endpoints`: website, RSS/Atom feed, public API, YouTube channel, podcast feed, public social account, or other endpoint; endpoint owner entity, platform, URL/ID, access method, terms/policy review, status, and health.
- `source_facets`: normalized or controlled-vocabulary tags for source type, medium, geography, language, and content mode. Facets overlap; do not encode them as one exclusive category.
- `source_endpoint_facets`: many-to-many endpoint/source facet assignments with provenance and dates.
- `entity_source_roles` / `entity_source_role_review_history`: overlapping source-role assignments and append-only human review decisions with evidence references. A CSV type may suggest a role but must not set orientation, editorial practice, ownership, or credibility.
- `source_directory_import_runs` / `source_directory_entries`: transactional import history and the latest preserved CSV row, mapped fields, stable key, entity/endpoint association, and raw headers/cells. Re-imports must be idempotent and must not overwrite independently reviewed entity or endpoint fields.
- `source_endpoints` feed-verification fields: application verification status, check/success timestamps, error, HTTP status, parser result, and method. `feed_verification_attempts` is an append-only history, separate from source review and ingestion runs.

## 2. Content and story intelligence

- `content_items`: normalized article, episode, video, post, livestream, or other item. Store source endpoint/entity, canonical URL/platform ID, title, author/host, content mode and distinct content role, language, published/updated/collected timestamps, permitted excerpt/reference, extraction metadata/version, fingerprint, and rights/retention metadata.
- `content_item_revisions`: observed headline/metadata revisions and correction history; avoid overwriting historical facts silently.
- `story_clusters`: event/issue identity, summary, location/topic, status, time range, and review metadata.
- `story_cluster_items`: item membership, match confidence/signals, method version, reviewer state, and inclusion/exclusion rationale.

## 3. Editorial orientation and practice

- `orientation_assessments` (implemented): subject entity, scope, primary category or unclassified/insufficient-evidence/under-review state, issue context, assessed period/effective dates, method version, rationale, confidence, review status, reviewer, and supersession history. It is the authoritative home for orientation; do not store orientation in the generic assessment table.
- `orientation_assessment_evidence` / `assessment_evidence`: evidence links to content items, public records, source documents, or other evidence; include support/counterevidence role, excerpt/reference, provenance, date, and rationale. Reviews append a superseding assessment rather than editing history.
- `editorial_practice_assessments` (implemented): subject/scope, separate dimensions for verification/transparency, reporting/opinion separation, and advocacy/partisanship; display labels/reason codes, method version, evidence, confidence, and review state. Each row records exactly one dimension, and reviews append a superseding row rather than editing history.
- Do not use one shared `bias_score` or `credibility_score` as a substitute for these records.

## 4. Coverage and framing

- `coverage_metrics` or query-derived views: story, time window, filter definition, denominator policy, item count, unique source count, category counts, unclassified count, method version, and generated timestamp. Prefer deriving from source data; persist snapshots only when reproducibility/performance requires them.
- `coverage_gap_alerts`: story, alert type (establishment/mainstream/cross-spectrum), observed segments, comparison baseline, window, threshold/method version, sample sufficiency, confidence, evidence, status, and review/correction history.
- `framing_assessments`: content item, framing dimensions, exact evidence spans, labels, method version, confidence, limitations, and human review.
- `framing_comparisons`: story cluster and comparable item set, comparison window, reference context, generated comparison version, and review status.

## 5. Ownership and conflict watch

- `entity_relationships` is the canonical ledger; do not duplicate relationship facts in free-text profile fields.
- `conflict_watch_alerts`: content item/story, related entity/relationship, relevance rationale, evidence, method version, status, and review/correction history.
- Relationship status must distinguish verified, attributed, disputed, alleged, historical, and unknown. Store valid-from/valid-to separately from captured-at/reviewed-at.

## 6. Claims and evidence

- `claims`: normalized factual claim, source content item, claim span, scope, status, and extraction/review metadata.
- `evidence_items`: source URL/ID, entity, publication date, evidence type, provenance, permitted excerpt/reference, independence/directness metadata, and retrieval metadata.
- `claim_evidence`: claim/evidence relationship (supports, contradicts, qualifies, inconclusive), rationale, confidence, and reviewer state.
- Claim assessments must preserve mixed and unresolved outcomes; do not force binary truth labels.
- `claim_assessments` / `claim_assessment_evidence` (implemented): append-only assessments that reference the prior assessment for supersession, with per-assessment evidence relations kept separate from the shared `claim_evidence` links.
- `research_findings` / `research_finding_dependencies` (implemented): append-only evidence-research records for one publisher entity (identity, ownership, affiliation, funding, syndication, conflict disclosure), with proposed relationship fields, methodology version, researcher attribution, status, and supersession. Each reference is stored as an `evidence_items` row linked through provenance; findings never write `entity_relationships` directly.

## 7. Governance and audit

- `methodology_versions`: named methodology, version, effective date, change rationale, and publication state.
- `reviews`: human reviewer action, target, rationale, timestamp, and resolution.
- `reports_and_appeals`: user-submitted correction/dispute, target, evidence, workflow state, and resolution.
- `audit_events`: actor, action, target, timestamp, and before/after references as appropriate.
- `ingestion_runs` / `source_health`: source polling, fetch status, errors, latency, timestamps, and endpoint health.
- `configuration_entries` / `configuration_history` (implemented): validated namespace/key settings with append-only history for rollback and audit. Operational tables such as `ingestion_providers` remain the source of truth for what is actually running.
- `provider_credentials` (implemented): write-only provider credentials stored as AES-256-GCM ciphertext with a separate nonce, auth tag, key version, and masked hint. No plaintext column exists; the encryption key comes from a server-side environment secret.
- `agent_call_reservations` (implemented): PostgreSQL-backed slots that enforce the global model-call concurrency limit across workers, with expiry-based reclamation.

## 8. Data integrity and constraints

- Use foreign keys, unique canonical identifiers, check constraints, and indexes aligned to actual queries.
- Model relationships and facets with join tables; do not store arrays of arbitrary labels where referential integrity matters.
- Independent newsroom coverage requires an eligible reviewed newsroom role and journalism/reporting content. Government communications, official information, state broadcaster, aggregator, and primary-information records are excluded from that measure; disclose exclusions rather than silently counting them as newsroom coverage.
- Store timestamps in UTC; retain original timezone/offset where supplied and display local time appropriately.
- Preserve effective dates and observation dates separately.
- Make ingestion and job processing idempotent.
- Keep article text, video/audio, and social content subject to source-specific rights and retention policies. Prefer metadata, links, and legally permitted short excerpts; do not store or republish full protected content without legal basis.
- Keep personal data minimal; apply retention and deletion rules.
- Keep synthetic fixtures out of production tables. Demonstration records are TypeScript fixtures in `src/fixtures/`, are rendered only under `/demo`, and are excluded from counts and analytical queries.
- Distinguish acquisition provenance: live-ingested records, human-curated records, synthetic fixtures, and automated test fixtures are not interchangeable.
- All schema changes require version-controlled migrations and tests from an empty database.

## 9. Proposed autonomous entities

These were originally **logical entities for planning only**. Several now exist as real
tables (`agent_definitions`, `agent_tasks`, `agent_task_attempts`, `agent_usage_records`,
`agent_call_reservations`, `framing_assessment_reviews`, `research_findings`); the rest
remain planned. Existing article, story, entity, provider-provenance, and audit tables
remain authoritative and are referenced rather than duplicated.

| Entity                         | Purpose and key fields                                                                                                                                                      | Relationships                           | Provenance / retention / immutability                        | Indexing / access                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `agent_definitions`            | Registered agent key, role, autonomy level, allowed tools, policy version, active flag                                                                                      | Referenced by tasks and decisions       | Versioned, retained; new versions supersede, never overwrite | Unique agent key + version; owner/admin read, orchestrator write                      |
| `agent_tasks`                  | Task id, agent, kind, priority, inputs, budget, deadline, lease, status, dependencies                                                                                       | Parent/child tasks; decisions; attempts | Operational mutable state with append-only status history    | Status + available time, agent, lease expiry; orchestrator and owning agent           |
| `agent_task_attempts`          | Attempt number, started/completed, model, tokens, cost, error, fencing token                                                                                                | Belongs to a task                       | Append-only, retained for cost and reproducibility           | Task + attempt, started time; orchestrator/owner                                      |
| `evidence_records`             | Ledger id, claim, URL/document, source identity, type, timestamps, excerpt/metadata, relation, independence group, verification/availability, methodology and agent version | Claim, source, decisions, supersession  | Append-only; never deleted, only superseded/inaccessible     | Claim, source, independence group, retrieved time; agents read, evidence agent writes |
| `evidence_relationships`       | From/to evidence, relation (duplicates, derives from, contradicts, same press release), rationale                                                                           | Evidence records                        | Append-only                                                  | From/to evidence; integrity and evidence agents                                       |
| `evidence_independence_groups` | Group id, origin description, dependency basis, methodology                                                                                                                 | Groups evidence records                 | Append-only, versioned                                       | Group id; read broadly, written by evidence/integrity agents                          |
| `claim_assessments`            | Assessment id, claim, outcome, dimensions, policy version, decision reference                                                                                               | Claims, decisions, evidence             | Append-only with supersession                                | Claim + assessed time; claim agent writes, owner reads                                |
| `agent_decisions`              | Decision id, task, agent, model/provider, prompt/methodology versions, evidence refs, outcome, rationale, dimensions, timestamp                                             | Tasks, evidence, revisions              | Immutable; corrections reference prior decision              | Task, agent, time, outcome; orchestrator writes, owner reads                          |
| `decision_revisions`           | Prior decision, new decision, reason, actor, timestamp                                                                                                                      | Decisions                               | Append-only correction chain                                 | Prior decision; integrity agent writes                                                |
| `methodology_versions`         | Name, version, effective date, rationale, publication state                                                                                                                 | Decisions, assessments, evaluations     | Immutable once effective                                     | Name + version; owner publishes                                                       |
| `evaluation_runs`              | Agent version, dataset version, metrics, model versions, pass/fail, artifact reference                                                                                      | Agent definitions, methodology          | Retained; never overwritten                                  | Agent + time; evaluators and owner                                                    |
| `agent_cost_records`           | Task, agent, model, tokens, estimated cost, window                                                                                                                          | Tasks                                   | Append-only; retention per finance policy                    | Agent + time; owner and orchestrator                                                  |

Shared rules: UUID identifiers, UTC timestamps, foreign keys to existing records,
Zod-validated writes, parameterized SQL, least-privilege access, and no secrets or full
copyrighted article bodies. Mutable operational state (`agent_tasks`) is separate from
immutable history (`evidence_records`, `agent_decisions`, `decision_revisions`).
