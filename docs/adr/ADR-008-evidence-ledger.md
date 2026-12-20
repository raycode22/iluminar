# ADR-008: Evidence Ledger as a Foundational Component

- Status: Accepted direction; not implemented.
- Context: Autonomous assessments are only credible if every conclusion resolves to preserved evidence with provenance, independence, and revision history.
- Decision: Maintain an append-only Evidence Ledger as the authoritative reference for consequential decisions. Records include origin, type, timestamps, permitted excerpt/metadata, support or contradiction, independence group, verification and availability status, methodology version, agent/model version, decision references, and supersession history.
- Rules: Repetition of one origin is not corroboration. Syndicated or press-release-derived evidence shares a dependency group. Original provenance survives normalization.
- Consequences: Claim and media assessments must cite ledger identifiers. Retention follows publisher/provider terms and metadata-only storage rules.
