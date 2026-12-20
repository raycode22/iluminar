# ADR-006: AI-Autonomous Operating Model

- Status: Accepted direction; agent implementation is incremental and not yet built.
- Supersedes: the assumption that a human editorial workforce performs routine review.
- Context: Iluminar's owner is a solo developer. Human-operated review does not scale to continuous Philippine news investigation, and the product's value depends on traceable, continuous evidence work.
- Decision: Operate Iluminar as an AI-autonomous system under owner-defined policy. Specialized agents perform routine research, verification, analysis, monitoring, and internal administration without per-decision owner approval. The owner controls strategy, security, budgets, infrastructure, exceptional escalations, and restricted actions.
- Preserved: Evidence-backed methodology, separation of analytical dimensions, publisher/provider restrictions, append-only audit, existing RBAC/authentication/ingestion, and no-AI-attribution repository governance.
- Consequences: New agent runtime, Evidence Ledger, task orchestration, evaluation, and owner controls are required. Human-review tables remain as escalation and audit records. Autonomy increases only after documented evaluation.
