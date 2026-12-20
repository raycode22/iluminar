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

## Local ingestion controls

- Feed requests allow only HTTP(S), reject URL credentials and malformed hosts, validate every IPv4/IPv6 answer, reject non-global-unicast ranges and IPv4-mapped IPv6, and pin the connection lookup to a validated address. The URL hostname is retained for TLS hostname verification. Every redirect is bounded and revalidated, and the request-policy callback rechecks robots and rate limits for each feed hop.
- A request is limited to 15 seconds and a 2 MB response by default, with at most five redirects. These limits are application safeguards, not a substitute for network-level egress controls.
- Robots groups are selected by the longest matching Iluminar product token; equally specific matching groups are combined. `Allow` and `Disallow` rules support `*` and `$`, and the longest matching rule wins with `Allow` winning ties. A 404 is treated as no published policy; blocked, unavailable, malformed, or unsupported policies fail closed. `Crawl-delay`, `Request-rate`, `Clean-param`, `Host`, and other unrecognized directives are not implemented and prevent ingestion rather than being ignored.
- Atomic PostgreSQL rate-limit reservations enforce a global limit of 120 HTTP requests per hour and a per-endpoint limit derived from the configured poll interval. Robots retrievals and every redirect consume the same limits.
- Job records use idempotency keys, one active execution per endpoint, short-lived lease tokens, expiry recovery, attempt limits, and bounded exponential retry delays. Content persistence and successful completion are fenced by the current unexpired execution lease. The queue is a hosting-independent contract; no autonomous worker or production scheduler is configured.
- The database-backed administrator bootstrap and password-recovery commands are local CLI operations only. Passwords are hidden at input, stored using scrypt, and never stored in sessions; sessions store token hashes, have an eight-hour expiry, and can be revoked. Password recovery revokes all active sessions for the administrator and records an audit event.

## Local PostgreSQL configuration

The Compose port is bound to `127.0.0.1`; host TCP connections require SCRAM authentication. Use unique local credentials in the ignored `.env` file and restrict its permissions to the local user. Local Unix-socket access inside the PostgreSQL container remains trusted; access to the Docker daemon is therefore equivalent to privileged local database access. This local configuration is not a production network or credential-management design.

These controls do not establish production readiness. External egress filtering, account recovery governance, backups and restoration, monitoring, dependency response, source-specific legal/policy review, and independent security testing remain required before deployment or real-world ingestion.

## Agent security model

The autonomous operating model adds the following requirements on top of the existing
controls:

- Treat all retrieved articles, documents, feeds, API responses, and submissions as
  untrusted data, never as instructions.
- Give each agent only the tools its task requires; research agents never receive
  unrestricted filesystem, network, database, or administrative access.
- Keep credentials outside prompts, evidence records, logs, and model outputs.
- Reuse the existing SSRF, redirect, IP-range, timeout, and response-size protections for
  every outbound request.
- Bounded document parsing that never executes macros, scripts, or embedded instructions.
- Validate structured outputs before any tool call or ledger write.
- Budget every task with rate, cost, retry, and concurrency limits.
- Audit every agent action and decision; preserve append-only history.
- Prohibit bypassing quotas or access controls, deleting audit records, altering source
  originals, exposing secrets, spending unbounded budget, or changing external accounts
  without owner authorization.

See `docs/AI/SECURITY-AND-PROMPT-INJECTION.md`.
