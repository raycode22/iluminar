# Autonomous Decision Policy

Status: proposed. Thresholds require evaluation and owner approval before use.

## Separate dimensions

Never reduce a decision to one confidence score. Record each dimension:

1. Evidence quality (primary, direct, complete, legible).
2. Source reliability for this specific claim.
3. Source independence from other evidence.
4. Corroboration across independent origins.
5. Contradiction strength.
6. Temporal relevance and staleness.
7. Directness to the proposition.
8. Methodological uncertainty.

## Outcome states

| State        | Minimum expectation                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------- |
| Verified     | Direct primary evidence, or multiple independent strong sources; no unresolved strong contradiction |
| Corroborated | Independent evidence agrees, but primary documentation is incomplete                                |
| Supported    | Evidence favors the proposition without meeting corroboration                                       |
| Disputed     | Credible evidence both supports and contradicts                                                     |
| Unverified   | Not enough evidence either way                                                                      |
| Inconclusive | Evidence is inaccessible, ambiguous, or methodologically uncertain                                  |
| Retracted    | The originating source withdrew the claim                                                           |
| Superseded   | A later assessment replaces it, with history retained                                               |

## Policy requirements

- Primary sources are preferred, but are evaluated for authenticity and scope.
- Independence groups, not article count, determine corroboration.
- Strong contradictions block a positive outcome even when supportive items are numerous.
- Anonymous-source claims require separate treatment and cannot alone establish a verified outcome.
- Social-media material is attributed, never treated as independent verification.
- AI-generated or manipulated material is flagged and not treated as evidence of the event.
- Missing or inaccessible evidence is recorded as such, not inferred.
- Assessments expire and reopen on new evidence or challenge.
- Corrections and retractions append; they never erase history.

## Reproducibility

Each decision stores the policy version, agent/model version, evidence identifiers,
dimension values, and rationale. A decision is reproducible from those inputs.

No single model assertion may become another agent's evidence without independent
evaluation.
