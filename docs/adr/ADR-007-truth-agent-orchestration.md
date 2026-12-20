# ADR-007: Multi-Agent Truth Architecture

- Status: Accepted direction; not implemented.
- Context: A single unrestricted model prompt cannot provide reproducible evidence, tool scoping, or integrity review for consequential Philippine media analysis.
- Decision: Implement the Truth Agent as a coordinated system: a Truth Orchestrator plus Source Intelligence, Evidence Research, Claim Verification, News Intelligence, Media Analysis, Monitoring, and Integrity agents. They share versioned task, evidence, and decision contracts.
- Constraints: Agents exchange records and evidence identifiers, not unchecked free-form conclusions. Downstream agents independently evaluate evidence. Every task is leased, budgeted, audited, and reproducible.
- Consequences: Requires a provider-neutral model abstraction, tool grants, task state, observability, and per-agent evaluation before enablement.
