# Testing Strategy

## Unit

Test domain rules for source entities and overlapping facets; effective-dated relationships; orientation category validation and administration-relative periods; editorial-practice dimensions; story normalization; share denominator/category aggregation; unknown-category handling; sample sufficiency; gap alert rules; evidence state transitions; and audit/version behavior.

## Integration

Run against PostgreSQL. Test Drizzle queries, foreign keys, uniqueness, constraints, transactions, indexes, relationship joins, analytical queries, audit history, and migrations from an empty database.

## Ingestion contracts

Use deterministic fixtures for RSS/Atom variants, approved API responses, malformed feeds, redirects, missing metadata, duplicates, oversized responses, timeouts, hostile HTML, unsupported formats, and platform-policy/permission failures. No real platform scraping in tests unless explicitly authorized and compliant.

## Analytical evaluation

Build human-reviewed Philippine examples across regions, languages, source types, platforms, and political periods. Measure inter-reviewer agreement, uncertainty, false positives/negatives, and coverage bias. Evaluate:

- Orientation assessments, including mixed/issue-dependent and unclassified cases.
- Editorial-practice labels without conflating rigor and partisanship.
- Story clustering and same-event matching.
- Coverage share denominator integrity and unknown-category accounting.
- Coverage-gap alert precision and false-positive behavior.
- Framing spans, context comparisons, and human correction.
- Ownership relationship evidence status and Conflict Watch relevance.
- Claim/evidence links and mixed/inconclusive outcomes.

## End-to-end

Use Playwright for search, story detail, timeline, coverage share drill-down, gap explanation, source profile, ownership disclosure, framing matrix, claim evidence, correction/report flows, filters, theme, density, responsive navigation, and accessibility.

## Accessibility

Automate basic checks and manually inspect keyboard navigation, focus, screen-reader labels, contrast, zoom/reflow, reduced motion, chart summaries, and alert semantics.

## Reliability and security

Test retries, idempotency, duplicate delivery, rate limits, source outages, partial failures, SSRF protections, hostile input, authorization, and prompt-injection isolation.

Never report a test as passing unless it was actually executed. A successful build is not proof of analytical validity or production readiness.

## Agent evaluation

Agent acceptance requires more than unit and integration tests:

- Deterministic unit tests for parsing, policy, and tool boundaries.
- Integration tests against PostgreSQL with disposable databases.
- Agent behavior evaluations against reviewed Philippine examples.
- Evidence-grounding checks: every conclusion resolves to valid ledger records.
- Citation validity and accessibility checks.
- Contradiction-handling and abstention tests.
- Prompt-injection and secret-exfiltration tests.
- Regression datasets and model-version comparisons.
- Cost and latency measurements.
- Failure, lease-expiry, and recovery tests.
- Authorization tests for each autonomy level and restricted action.

Detection targets: unsupported conclusions, fabricated evidence, invalid citations,
duplicate evidence counted as independent, incorrect source attribution, confidence
inflation, unjustified certainty, and incorrect corrections. Evaluations are rerun when a
model, prompt, tool, or methodology version changes, and results are retained with that
version. See `docs/AI/AGENT-EVALUATION.md`.
