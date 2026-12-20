# AI Operations

Status: proposed owner-control specification.

## Dashboard

The owner needs one operational view of:

- Active agents and running tasks.
- Completed, failed, and stalled investigations.
- Pending research and unresolved claims.
- Evidence collection and source-health changes.
- Provider and model quota, usage, and cost.
- Agent decisions, corrections, and reopened work.
- Security events.

## Owner controls

Pause, resume, inspect, and constrain agents; set budgets and concurrency; revoke tool
grants; require escalation for defined risk levels. Routine investigations do not wait
for owner approval.

## Escalation

Escalate when: evidence conflicts irreconcilably, a decision would name an identifiable
person or organization adversely, legal risk is plausible, a restricted action is
requested, budgets are exhausted, integrity checks fail repeatedly, or a security event
occurs.

## Existing operational subsystems

Ingestion, provider quotas, source verification, relevance review, relationship
evidence, and audit browsing remain the operational base. Agent tasks attach to those
records rather than duplicating them.
