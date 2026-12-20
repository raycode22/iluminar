# Project Context

Iluminar is an original Philippine news intelligence and media-framing platform inspired by cross-source story comparison. It is not a Western left/center/right bias-rating clone. Its core work is to compare coverage across Philippine national, regional, grassroots, watchdog, commercial, establishment, state/institutional, religiously affiliated, and creator-led digital sources, while preserving the distinction between editorial orientation, editorial practice, article framing, ownership relationships, and claim evidence.

The core product modules are Philippine Media Landscape; Story Intelligence; Coverage Share Meter; Coverage Gap Alerts; Editorial Practice Profile; Patronage & Ownership Ledger / Conflict Watch; Headline & Framing Matrix; Claim Analysis; and a multidimensional Media Explorer.

The five local orientation umbrellas are Grassroots / Progressive Left; Opposition / Administration-Critical; Institutional / Corporate Center; Establishment / Pro-Administration; and Populist / Factional-Partisan. They are time-bound, evidence-backed descriptors—not fixed identities, truth scores, or a forced classification. Mixed, issue-dependent, unclassified, and insufficient-evidence states are required.

Digital source facets overlap. Platform/format, source type, geography, language, content mode, ownership, and editorial orientation are independent dimensions. Example outlets and groups in planning documents are research candidates, not pre-verified classifications or ownership findings.

Coverage share describes Iluminar's observed sample, not total national coverage, reach, influence, or public opinion. Coverage gaps describe observed disparities, not proof of suppression or intent. Ownership/Conflict Watch alerts are contextual disclosures, not accusations. AI output is not evidence.

The stack is strict TypeScript, Next.js, PostgreSQL, Drizzle, Tailwind CSS v4, daisyUI v5, Docker Compose, Vitest, and Playwright. Local development first; Supabase is the eventual hosted PostgreSQL provider and Cloudflare the intended hosting/edge platform, subject to runtime validation. No Go crawler and no Railway hosting.

The UI uses Color Hunt seeds `#19183B`, `#708993`, `#A1C2BD`, and `#E7F2EF`, System/Light/Dark appearance, and Compact/Comfortable/Spacious density.
The analytical framework has eight separate dimensions: political alignment, institutional orientation, editorial perspective, ownership and interests, issue-based perspective, geographic perspective, coverage diversity, and article framing. The three product layers are Media Landscape, Coverage Comparison, and Claim Analysis. See `MEDIA-INTELLIGENCE-METHODOLOGY.md` for definitions and guardrails.

**Strategic direction:** Iluminar is now designed as an AI-autonomous platform. The
owner is the sole human orchestrator; specialized agents perform routine work under
policy. See `docs/AI/AUTONOMOUS-OPERATING-MODEL.md`. The human-review language above
describes the preserved evidence standard and existing records, not a planned editorial
workforce.
