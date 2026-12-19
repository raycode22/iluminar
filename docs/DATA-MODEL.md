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

- `orientation_assessments`: subject entity, scope, primary category or unclassified/mixed state, issue-specific descriptors, assessed period/effective dates, method version, rationale, confidence, review status, and supersession history.
- `assessment_evidence`: evidence links to content items, public records, source documents, or other evidence; include support/counterevidence role, excerpt/reference, provenance, date, and rationale.
- `editorial_practice_assessments`: subject/scope, separate dimensions for verification/transparency, reporting/opinion separation, and advocacy/partisanship; display labels/reason codes, method version, evidence, confidence, and review state.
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

## 7. Governance and audit

- `methodology_versions`: named methodology, version, effective date, change rationale, and publication state.
- `reviews`: human reviewer action, target, rationale, timestamp, and resolution.
- `reports_and_appeals`: user-submitted correction/dispute, target, evidence, workflow state, and resolution.
- `audit_events`: actor, action, target, timestamp, and before/after references as appropriate.
- `ingestion_runs` / `source_health`: source polling, fetch status, errors, latency, timestamps, and endpoint health.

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
