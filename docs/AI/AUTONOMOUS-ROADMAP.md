# Autonomous Roadmap

Authoritative dependency order. Each milestone requires an approved specification,
tests, and acceptance review; agents are enabled one at a time.

## 1. Documentation and architecture transition

- Objective: consistent operating model, terminology, autonomy, data, security, evaluation.
- Dependencies: none. Scope: documentation only.
- Database/API/UI: none. Agent capabilities: none.
- Security: preserve all existing controls. Testing: documentation consistency review.
- Acceptance: no unresolved contradictory source-of-truth documents.
- Exclusions: agent runtime.

## 2. Agent execution foundation

- Objective: provider-neutral runtime, structured outputs, tool grants, leases, budgets, audit.
- Dependencies: 1. Scope: interfaces, task lifecycle, fake model, evaluation harness.
- Database: agent definitions/tasks/attempts/cost records. API: internal task service.
- UI: minimal task inspection. Agent capabilities: none enabled.
- Security: tool allowlists, cost limits, injection boundaries.
- Testing: unit, integration, lease/retry, budget, injection fixtures.
- Acceptance: a fake agent completes a bounded task reproducibly with full audit.
- Exclusions: real specialized agents.

## 3. Evidence Ledger

- Objective: append-only evidence with provenance, independence groups, supersession.
- Dependencies: 2. Database: evidence records, relationships, groups.
- API: ledger read/write service; UI: evidence inspection.
- Security: scoped writes, no secrets, metadata only.
- Testing: provenance, dependency grouping, immutability, retention.
- Acceptance: decisions resolve to valid ledger records and duplicates are not independent.

## 4. Truth Orchestrator and task management

- Objective: prioritization, assignment, leases, dependencies, reassessment, corrections.
- Dependencies: 3. Database: decision/revision records.
- UI: task queue and decision history. Agent capabilities: orchestration only.
- Testing: concurrency, fencing, stalled tasks, reassessment.
- Acceptance: duplicate delivery cannot commit twice; every decision is reproducible.

## 5. Source Intelligence Agent

- Objective: research and maintain publisher identity, domain, feeds, geography, language.
- Dependencies: 2–4. Agent level A1.
- Database: source metadata and verification history.
- Testing: evidence grounding, identity conflicts, unknown preservation.
- Acceptance: changes are evidence-backed and reversible; no ownership inference.

## 6. Evidence Research Agent

- Objective: find primary, official, independent, and contradictory evidence.
- Dependencies: 3–5. Agent level A1.
- Testing: dependency detection, inaccessible evidence, prompt injection.
- Acceptance: every collected item is attributed and grouped by origin.

## 7. Claim Verification Agent

- Objective: extract, decompose, and assess claims against ledger evidence.
- Dependencies: 6. Agent level A2.
- Testing: contradiction handling, abstention, calibration, adverse-finding escalation.
- Acceptance: no forced definitive outcome; all states documented and reproducible.

## 8. News Intelligence Agent

- Objective: event identity, grouping, timelines, contradictions, corrections.
- Dependencies: 7. Agent level A2.
- Testing: same-event vs same-subject, retractions, low-confidence merges.
- Acceptance: uncertain groups remain reviewable; no automatic merge on shared subject.

## 9. Media Analysis Agent

- Objective: framing, attribution, documented ownership, publisher-level orientation.
- Dependencies: 8. Agent level A1 for public orientation labels.
- Testing: dimension separation, counterevidence, no credibility score.
- Acceptance: assessments carry scope, period, evidence, uncertainty, method version.

## 10. Integrity Agent

- Objective: validate provenance, dependency, citations, contradictions, policy compliance.
- Dependencies: 5–9. Agent level A1 with blocking findings.
- Testing: fabricated citations, duplicated evidence, unsupported conclusions, cross-agent conflict.
- Acceptance: downstream acceptance requires integrity clearance.

## 11. Monitoring and autonomous operations

- Objective: scheduling, health, retries, anomaly detection, owner dashboard, pause/resume.
- Dependencies: 4–10. Agent level A2 for permitted retries.
- Testing: outage, quota, circuit, security event, owner controls.
- Acceptance: operations are observable and bounded; no autonomous external action.

## 12. Evaluation, reliability, and production readiness

- Objective: calibration, adversarial testing, cost/performance, runtime validation, security review.
- Dependencies: 11. Testing: full evaluation matrix and regression datasets.
- Acceptance: documented gates pass and the owner explicitly approves deployment.
- Exclusions: deployment or provisioning without separate approval.
