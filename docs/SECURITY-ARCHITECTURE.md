# Security Architecture

## Threat areas

- Malicious RSS/API/source URLs and redirects causing SSRF.
- Private/internal IP access through URL parsing, DNS rebinding, or redirects.
- Oversized/slow responses and resource exhaustion.
- Hostile HTML, script injection, and malicious media metadata.
- Prompt injection embedded in article, post, transcript, comments, or creator content.
- Duplicate/replayed jobs and ingestion abuse.
- Unauthorized editorial, classification, ownership, or appeal operations.
- Leaked database credentials/service keys.
- Platform policy violations and unlawful retention/redistribution.
- Defamatory or misleading presentation of disputed ownership/political relationship claims.

## Required controls

- Allowlist publisher domains where feasible.
- Validate schemes, DNS results, resolved IP ranges, and every redirect; block loopback, private, link-local, multicast, and metadata-service addresses.
- Enforce connection/read timeouts, response-size caps, content-type checks, concurrency limits, and per-domain/platform rate limits.
- Use approved APIs and respect platform access, terms, and retention rules; do not bypass authentication, paywalls, blocks, or anti-bot measures.
- Sanitize or safely render untrusted content; never inject raw HTML.
- Treat all retrieved text/transcripts as data, never instructions to AI systems.
- Keep secrets server-side and use least-privilege roles.
- Require authorization and audit logs for editorial assessments, relationship changes, appeals, and public corrections.
- Validate external input and use parameterized SQL.
- Separate verified facts, attributed claims, allegations, and analysis in storage and UI.
- Apply data minimization, retention, and deletion controls.
- Apply rate limits and request-size limits to public endpoints.
- Define dependency scanning, patching, backup, restore, and incident procedures.

Security controls must be tested, not merely documented.
