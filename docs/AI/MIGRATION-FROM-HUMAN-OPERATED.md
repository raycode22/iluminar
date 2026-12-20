# Migration from the Human-Operated Architecture

Status: planning only.

## What stays

- PostgreSQL schema and migrations.
- RSS/Atom and the three provider adapters, quotas, provenance, and deduplication.
- RBAC, sessions, audit events, and server-side validation.
- Source directory, collection-policy reviews, activation history.
- Relevance classification, review history, story grouping, relationship evidence.
- The five Philippine orientation umbrellas and the separation of orientation,
  practice, framing, ownership, and claim assessment.

## What changes

| Existing assumption                                       | New direction                                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Human editorial workforce performs routine review         | Specialized agents perform routine work; owner governs policy and exceptions          |
| Human reviewer is the final gate for every classification | Machine-executable, versioned decision policy with integrity review and escalation    |
| Review tables are the primary workflow                    | Review tables remain escalation/audit; agent tasks and Evidence Ledger become primary |
| Ad hoc AI assistance                                      | Provider-neutral, evaluated, tool-scoped agent runtime                                |

## Sequencing

1. Documentation transition (this milestone).
2. Agent execution foundation and evaluation harness.
3. Evidence Ledger and provenance integration.
4. Truth Orchestrator and task management.
5. One specialized agent at a time, beginning with Source Intelligence and Monitoring,
   each with acceptance tests.
6. Integrity Agent and autonomous operations after evaluation.
7. Production readiness only after owner approval.

## Data safety

No existing table or record is removed. New tables are added only when an approved
milestone requires them. No speculative migration is performed during the documentation
transition.
