# Agent Evaluation

Status: proposed. No agent may be enabled for autonomous action without evaluation.

## Evaluation set

Human-reviewed Philippine examples spanning regions, languages, formats, publisher
types, and political periods, plus adversarial cases:

- Conflicting primary documents.
- Syndicated copies posing as independent corroboration.
- Fabricated or inaccessible citations.
- Prompt injection in retrieved content.
- Stale and retracted claims.
- Ownership allegations versus verified records.

## Measures

- Claim extraction precision/recall.
- Evidence relevance and independence classification.
- Outcome calibration (when the agent says Verified/Supported, how often does the
  reviewed set agree?).
- Contradiction detection.
- False-positive rate for adverse findings.
- Refusal/abstention quality when evidence is insufficient.
- Cost, latency, and reproducibility across runs.
- Prompt-injection resistance and secret leakage.

## Gates

Each agent has documented thresholds. A failed gate blocks enablement or requires
narrower autonomy. Evaluations are rerun when the model, prompt, tools, or methodology
version changes. Results are stored with the versioned artifacts.
