# Open Decisions

Do not silently decide these questions. The PRD and `MEDIA-INTELLIGENCE-METHODOLOGY.md` define the product intent; unresolved operational thresholds and policy choices remain open until evidence and owner approval exist.

## Product and methodology

- Initial monitored publisher, creator, podcast, and platform source list, including source inclusion criteria.
- Research protocol and review panel for real-world source orientation assessments.
- Exact evidence thresholds, confidence calibration, assessment period, and review cadence for the five Philippine orientation categories.
- Whether and how orientation categories are displayed publicly for a publisher vs individual program/channel.
- Editorial-practice rubric, scoring dimensions, and label display; ensure Opinion-Heavy and Unverified/Partisan are not treated as the same dimension.
- Story-cluster matching thresholds and manual correction workflow.
- Coverage Share minimum sample/source thresholds and treatment of unknown categories; calibrate with reviewed data.
- Coverage Gap baselines, thresholds, alert precision targets, and false-positive handling.
- Headline/framing taxonomy and evaluation protocol.
- Ownership evidence hierarchy, beneficial-ownership source standards, legal review, and dispute process.
- Conflict Watch relevance criteria and false-positive handling.
- Claim assessment states and evidence hierarchy.
- Supported platform APIs and permitted content fields/retention per platform.
- Language and regional coverage scope, beginning with feasible sources and evaluation capacity.
- User accounts, personalization, saved stories, and notifications.
- Copyright, excerpt, snapshot, and retention policy.

## Technical

- Exact supported Node.js LTS and package versions at implementation time.
- Next.js version and Cloudflare adapter after compatibility testing.
- Production background processing model.
- Supabase connection mode and Hyperdrive configuration.
- Search implementation beyond PostgreSQL full-text search.
- Object storage requirements and R2 retention policy.
- Authentication and authorization model.

## Operations

- Staging/production environments and approval gates.
- Backup frequency, retention, and restore objectives.
- Observability thresholds, incident response, and alert ownership.
- Budget limits and launch criteria.

## Autonomous operating model

- Model provider(s) and per-task model selection; budget ceilings.
- Agent runtime and scheduling target (local Node.js first; Cloudflare Queues,
  Workflows, or Cron later).
- Task lease, retry, and reassessment policy; autonomy levels per agent.
- Evidence Ledger schema, independence-group rules, retention, and correction model.
- Decision-policy thresholds and calibration for each outcome state.
- Integrity Agent review requirements and escalation triggers.
- Owner dashboard scope, pause/resume controls, and cost alerts.
- Prompt-injection evaluation set and enablement gates.
- Which existing human-review tables become escalation records versus remain operational.
- Legal review of autonomous publication boundaries and adverse-finding safeguards.
