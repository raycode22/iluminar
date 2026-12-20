# Truth Agent Specification

Status: proposed. The Truth Agent is an architecture, not a single prompt or a shipped feature.

## Mission

Continuously investigate Philippine news and current affairs, produce traceable
evidence-backed assessments, and revise them when evidence changes.

## Orchestration duties

- Prioritize investigations by public interest, evidence availability, staleness, and
  active corrections.
- Maintain task state, dependencies, leases, and budgets.
- Assign specialized agents and escalate unresolved work.
- Detect stalled or looping tasks and fail them safely.
- Schedule reassessment by temporal expiry and new-evidence triggers.
- Coordinate corrections, retractions, and supersession.
- Retain a complete, append-only decision history.

## Verification loop

1. **Frame** the proposition or event and its scope.
2. **Gather** primary documents, official records, independent reporting, and
   contradictory evidence.
3. **Group** evidence by dependency (same press release, syndicated copy, common owner).
4. **Assess** each dimension separately (quality, reliability, independence,
   corroboration, contradiction, temporality, directness, methodological uncertainty).
5. **Decide** using the versioned policy: Verified, Corroborated, Supported, Disputed,
   Unverified, Inconclusive, Retracted, or Superseded.
6. **Review** through the Integrity Agent.
7. **Record** the decision, evidence references, dimensions, and rationale.
8. **Reopen** when evidence changes, expires, or is challenged.

## Explicit non-claims

- No agent is implemented in this milestone.
- The system does not claim to determine absolute truth; it records the best
  evidence-backed assessment available, with uncertainty and revision history.
- Social-media repetition is not corroboration.
- One model's assertion never becomes another agent's evidence without independent
  evaluation.

See [DECISION-POLICY.md](./DECISION-POLICY.md) and [EVIDENCE-LEDGER.md](./EVIDENCE-LEDGER.md).
