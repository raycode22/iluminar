# Autonomy Policy

Status: authoritative policy for agent authority. Implementation is incremental.

## Levels

| Level | Name                 | Meaning                                                         |
| ----- | -------------------- | --------------------------------------------------------------- |
| A0    | Propose              | Agent prepares a decision; owner or orchestrator policy decides |
| A1    | Act with audit       | Bounded internal action, fully recorded, no external effect     |
| A2    | Act and self-correct | A1 plus reassessment, correction, or reopening within policy    |
| A3    | Restricted           | Prohibited without explicit owner authorization                 |

Routine evidence investigation and internal verification operate at A1/A2. Externally
consequential or irreversible actions are A0/A3.

## Per-agent authority

| Agent               | Authorized tasks                                                              | Tools / data                                                    | Mutations                      | Default level | Escalation                                                                 |
| ------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------ | ------------- | -------------------------------------------------------------------------- |
| Truth Orchestrator  | Queue, prioritize, assign, lease, retry, schedule reassessment                | Task state, budgets, decision log                               | Task and decision state        | A2            | Budget exhausted, stalled task, conflicting decisions                      |
| Source Intelligence | Research identity, domain, feeds, geography, language, documentation, changes | Allowlisted HTTP, source registry read/write via scoped service | Source metadata with evidence  | A1            | Ownership claims, identity conflicts                                       |
| Evidence Research   | Find primary and independent evidence; group dependencies                     | Allowlisted HTTP, document parser, Evidence Ledger write        | Append evidence records        | A1            | Inaccessible or fabricated evidence                                        |
| Claim Verification  | Extract and decompose claims; assess evidence                                 | Ledger read/write, methodology policy                           | Append assessments             | A2            | Adverse finding about an identifiable person, irreconcilable contradiction |
| News Intelligence   | Group reports; build timelines; detect contradictions and corrections         | Article/story reads, story writes                               | Story membership and revisions | A2            | Low-confidence merges, retraction disputes                                 |
| Media Analysis      | Compare framing; research documented ownership; assess publisher orientation  | Article/story/relationship reads, assessment writes             | Append assessments             | A1            | Any real-source orientation label; ownership dispute                       |
| Monitoring          | Watch feeds, quotas, availability, failures, anomalies                        | Provider/source status reads, permitted retry tools             | Job retries and health records | A2            | Credential failure, repeated outage, security anomaly                      |
| Integrity           | Audit provenance, dependency, citations, contradictions, policy compliance    | Read-only across ledger and decisions                           | Review findings only           | A1            | Any integrity failure; blocks downstream acceptance                        |

## Common rules

- No agent may access secrets, unrestricted filesystem, arbitrary network, or administrative tools.
- Agent identity is recorded separately from human identity; agents cannot impersonate the owner or fabricate human approval.
- Every mutation is scoped, schema-validated, audited, and reversible or append-only.
- Retries are bounded with exponential backoff and jitter; no retry storm or infinite loop.
- Per-task and per-agent cost ceilings are reserved before model or network calls.
- Restricted conditions require explicit owner authorization and are never inferred.
