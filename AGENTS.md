# Repository agent instructions

## Autonomous operating model (current direction)

Iluminar is AI-autonomous: the owner is the sole human orchestrator, and evaluated
agents perform routine research, verification, and analysis under policy. Read
`docs/AI/AUTONOMOUS-OPERATING-MODEL.md` and the related `docs/AI` specifications before
proposing agent work. Preserve evidence, provenance, uncertainty, publisher/provider
restrictions, and append-only audit history. Do not implement agents during a
documentation milestone.

## Before acting

- Read `README.md`, `docs/PRD.md`, `docs/MEDIA-INTELLIGENCE-METHODOLOGY.md`, `docs/TECHNICAL-ARCHITECTURE.md`, `docs/DATA-MODEL.md`, `docs/DEVELOPMENT-GOVERNANCE.md`, and relevant ADRs.
- Inspect repository structure, package scripts, lockfile, environment examples, migrations, and `git status`.
- Do not overwrite existing work or assume this is a blank repository.
- Report conflicts between implementation and authoritative documents before broad changes.

## Product integrity

- Iluminar is a Philippine-focused news intelligence and media-framing platform inspired by cross-source comparison, not a Western left/center/right clone.
- Keep source identity, format, orientation, editorial practice, article framing, ownership, and claim evidence distinct.
- Five local orientation umbrellas are descriptive and time-bound. Support mixed, issue-dependent, unclassified, and insufficient-evidence states.
- Never classify a real source or assert ownership from examples, names, assumptions, or AI output alone. Require sourced evidence, method version, uncertainty, and human review.
- Coverage share describes only the disclosed observed sample. Coverage gaps are not proof of suppression or intent.
- Conflict Watch is a contextual disclosure of a documented relationship, not proof of editorial interference.
- Do not claim complete monitoring of all Philippine digital media.

## Engineering rules

- Use strict TypeScript; avoid `any` unless justified and localized.
- Keep a modular monolith initially. Do not introduce microservices without an approved ADR.
- Keep domain logic independent of Next.js request/route APIs.
- PostgreSQL is the source of truth for relational application data.
- Use Drizzle for schema, migrations, common queries, joins, transactions; parameterized SQL for complex PostgreSQL-specific work where clearer.
- All schema changes require reviewed, version-controlled migrations tested from an empty database.
- Validate external input at boundaries with Zod or the approved validation layer.
- Keep secrets server-side. Never commit credentials, tokens, private keys, or real production data.
- Make ingestion and background jobs idempotent, bounded, retry-safe, and observable.
- Respect publisher/platform policies, access restrictions, copyright, and retention rules.
- Add tests appropriate to each change. Do not claim tests passed unless run.
- Preserve accessibility, responsive behavior, design tokens, and all three density modes.
- Do not add dependencies or infrastructure without a concrete need.

## Cloudflare / Supabase boundary

- Local development is the current target.
- Do not deploy or provision hosted resources without explicit approval.
- Supabase is a future hosted PostgreSQL target; local PostgreSQL remains first-class.
- Cloudflare is intended future hosting/edge. Verify current Next.js adapter/runtime support before selecting deployment.
- Do not assume conventional long-running Node.js processes are directly compatible with Workers.
- Reassess background execution using Cloudflare Queues/Workflows or a compatible worker environment; do not assume Graphile Worker runs unchanged in Workers.
- Do not introduce Railway, Go, Cloudflare D1, or a second database unless the user explicitly revises the plan.

## Publication and authorship

- Follow `docs/DEVELOPMENT-GOVERNANCE.md` and `docs/GITHUB-PUBLICATION-PREFLIGHT.md`.
- Never add AI/agent identity, co-author trailers, contributor claims, badges, credits, or attribution to repository content or GitHub publication metadata.
- Do not falsify human identity or forge another person's authorship. A human maintainer must review, approve, and publish changes under their own authorized account.
- Preserve mandatory third-party license and copyright notices.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
