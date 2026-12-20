# Definition of Done

A change is complete only when applicable criteria are met.

## Product and analytical integrity

- Requirements trace to PRD and methodology.
- Orientation, editorial practice, article framing, ownership, and claim assessment remain separate.
- Every public assessment has scope, evidence/provenance, method version, timestamp, uncertainty, and review state.
- Unknown, mixed, insufficient-evidence, stale, and disputed states are handled.
- Coverage calculations disclose denominator, sample, time window, and unclassified items.
- Gap alerts do not imply suppression or intent without independent evidence.
- Ownership/Conflict Watch disclosures identify the exact relationship and evidence and do not assert interference.
- Human review/correction paths exist for consequential assessments.

## Product and design

- Responsive behavior checked.
- System/Light/Dark and Compact/Comfortable/Spacious checked.
- Loading, empty, low-sample, partial, stale, error, and success states handled.
- Keyboard and accessibility behavior checked; no color-only communication.
- Charts and alerts have text equivalents and methodology context.

## Engineering

- TypeScript strict checks, lint, formatting, and relevant tests pass.
- Database changes include reviewed migrations tested from an empty database.
- External input is validated; errors do not leak secrets.
- Jobs are idempotent, bounded, and observable.
- No unnecessary dependencies or infrastructure added.

## Data, security, and policy

- Authorization and least privilege reviewed.
- Secrets and personal data protected.
- SSRF and hostile content controls reviewed where applicable.
- Platform terms, access restrictions, copyright, excerpt, and retention constraints respected.
- Provenance, timestamps, relationship status, and audit history preserved.

## Documentation and publication

- Relevant docs and ADRs updated.
- No unsupported claims about test results or production readiness.
- Human maintainer reviews and approves.
- GitHub publication preflight passes.
- No prohibited AI/agent attribution or identity is present; required third-party notices remain intact.

## Agent-specific criteria

- The agent's autonomy level, tool grants, budgets, and escalation conditions are documented.
- Every conclusion references Evidence Ledger records and a methodology version.
- Outcome states and uncertainty are honest; an inconclusive result is acceptable.
- Agent identity, model version, task id, and decision id are recorded; no human approval is fabricated.
- Restricted actions are blocked and tested.
- Evaluation gates for the agent version pass, including injection and evidence-grounding tests.
- No existing security control, audit record, or publisher/provider restriction is weakened.
