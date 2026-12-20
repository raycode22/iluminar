# Autonomous Operating Model

Status: authoritative product direction, superseding the assumption that routine
editorial work requires a human editorial workforce.

## Product identity

Iluminar is an AI-autonomous Philippine news intelligence, evidence investigation,
and media-comparison platform. It continuously gathers, investigates, verifies,
contextualizes, and compares information about Philippine news and current affairs,
with traceable evidence behind every consequential assessment.

It helps a reader understand what happened, what is known, which claims are supported
or contradicted, what remains uncertain, how publishers differ, which primary documents
exist, and how ownership or institutional relationships provide context.

Iluminar never equates the most repeated narrative with truth.

## Human role

The owner is the sole human developer and strategic orchestrator. The owner sets
product direction, develops the system, configures strategy and security, authorizes
infrastructure and external accounts, reviews exceptional failures, and defines
high-level policy.

There is no planned editorial workforce, research team, or routine human-review
department. Human-submitted documents, statements, corrections, and evidence remain
valuable inputs, but they are evaluated and attributed like any other evidence. A human
submission is not automatically verified fact.

## Operating principles

1. **Autonomy by default for internal work.** Routine research, ingestion monitoring,
   relevance assessment, evidence gathering, metadata maintenance, story grouping,
   claim investigation, and internal assessments proceed without per-decision owner
   approval.
2. **Bounded autonomy.** Agents act only through explicit policies, scoped tools, and
   budgets. Restricted operations require owner authorization.
3. **Evidence before conclusion.** Every consequential decision references evidence
   records, a methodology version, separate quality dimensions, and a reproducible
   rationale.
4. **Insufficient evidence is a valid outcome.** No agent may force a conclusion to
   satisfy a workflow or dashboard.
5. **Uncertainty is visible.** Confirmed, probable, uncertain, and not-relevant states
   remain distinct.
6. **Corrections are first-class.** Reassessment, supersession, and retraction preserve
   the original decision.
7. **Publisher restrictions remain binding.** Provider access is not publisher
   permission, and no agent may bypass robots, quotas, access controls, or terms.
8. **Externally consequential actions are separate.** Internal analytical autonomy
   does not imply authority to contact publishers, spend money, change provider
   accounts, publish accusations, or provision infrastructure.

## Autonomy levels

| Level                   | Meaning                                                           | Examples                                                                  |
| ----------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A0 Propose              | Agent recommends; owner decides                                   | Changing external account settings, legal escalations                     |
| A1 Act with audit       | Agent performs a bounded internal action and records it           | Ingesting an authorized feed, updating metadata from evidence             |
| A2 Act and self-correct | Agent performs, evaluates, and reopens its own work within policy | Reassessing a claim after new evidence, correcting a story grouping       |
| A3 Restricted           | Never autonomous                                                  | Bypassing restrictions, deleting audit history, spending unbounded budget |

## Transition from the human-operated model

The existing application, database, RBAC, audit, ingestion, source registry, review
tables, and analytical vocabulary are retained. The transition is incremental:

1. Documentation and architecture (this milestone).
2. Agent execution foundation and evaluation.
3. Evidence Ledger integration.
4. Orchestrator and one agent at a time, each with acceptance tests.
5. Operational autonomy only after evaluation demonstrates reliability.

Existing human-review tables remain valid as audit and escalation records. They are not
deleted merely because the operating model changes.

## Preserved constraints

- No scraping or bypassing of publisher/provider restrictions.
- No full copyrighted article storage without a legal basis.
- No unsupported accusations about identifiable people or organizations.
- No deletion of historical evidence or audit records.
- No credentials or privileged information in agent context or outputs.
- No AI/agent attribution in repository content or publication metadata; product
  autonomy does not change repository authorship governance.

See [AGENT-ARCHITECTURE.md](./AGENT-ARCHITECTURE.md),
[TRUTH-AGENT.md](./TRUTH-AGENT.md), [EVIDENCE-LEDGER.md](./EVIDENCE-LEDGER.md), and
[DECISION-POLICY.md](./DECISION-POLICY.md).
