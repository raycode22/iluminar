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
- A centralized, code-only host denylist (`src/modules/ingestion/outbound-host-policy.ts`) is enforced in `safeFetchFeed` before DNS resolution and in provider fetches. It currently denies `gso.phivolcs.dost.gov.ph` and all of its subdomains, matching case-insensitively and ignoring a trailing root dot. A denial returns the typed code `HOST_DENIED` (or throws `OutboundHostDeniedError` in provider paths), never a generic error. There is deliberately no request, CSV, database, or environment input that can widen or bypass the list; changing it requires a reviewed code change. This is defense in depth behind the aggregator catalog's own CSV-level block, not a replacement for it.
- A request is limited to 15 seconds and a 2 MB response by default, with at most five redirects. These limits are application safeguards, not a substitute for network-level egress controls.
- Robots groups are selected by the longest matching Iluminar product token; equally specific matching groups are combined. `Allow` and `Disallow` rules support `*` and `$`, and the longest matching rule wins with `Allow` winning ties. A 404 is treated as no published policy; blocked, unavailable, malformed, or unsupported policies fail closed. `Crawl-delay`, `Request-rate`, `Clean-param`, `Host`, and other unrecognized directives are not implemented and prevent ingestion rather than being ignored.
- Atomic PostgreSQL rate-limit reservations enforce a global limit of 120 HTTP requests per hour and a per-endpoint limit derived from the configured poll interval. Robots retrievals and every redirect consume the same limits.
- Job records use idempotency keys, one active execution per endpoint, short-lived lease tokens, expiry recovery, attempt limits, and bounded exponential retry delays. Content persistence and successful completion are fenced by the current unexpired execution lease. The queue is a hosting-independent contract; no autonomous worker or production scheduler is configured.
- The database-backed administrator bootstrap and password-recovery commands are local CLI operations only. Passwords are hidden at input, stored using scrypt, and never stored in sessions; sessions store token hashes, have an eight-hour expiry, and can be revoked. Password recovery revokes all active sessions for the administrator and records an audit event.

## Google News RSS aggregation bounds

Google News RSS is an undocumented, unauthenticated aggregation surface, not an official API. Treat every response as untrusted data and never as the sole source of a publisher's identity or content.

URL construction:

- Derive `site:` values only from a validated publisher hostname: parse with `new URL()`, require `http:`/`https:`, reject credentials, ports, path, query, fragment, whitespace, and control characters, then lowercase and re-serialize. Never interpolate the raw CSV cell or a request parameter.
- Build the URL with `URLSearchParams` (`q=site:<hostname>`, fixed `hl=en-PH`, `gl=PH`, `ceid=PH:en`) so `&`, `#`, quotes, `OR`, `-`, and `site:` operators inside the value are encoded rather than interpreted. Topic values, if added later, need the same allowlist validation; do not accept a complete Google News URL from input.
- Accept only `news.google.com` with the fixed `/rss/search` path. The centralized denylist still applies to every hop.

Response handling:

- Keep the existing 15-second timeout, 2 MB `maxBytes` cap, redirect limit (five), XML/plain-text content-type check, and bounded item parsing. Do not raise these for Google. Cap accepted items per response and reject oversized titles/links through the existing Zod schema.
- Follow redirects only through `safeFetchFeed`, which revalidates DNS, IP range, scheme, credentials, and the host denylist at each hop. Never fetch a Google News article link directly; its redirect wrapper and final publisher host are untrusted.
- The XML parser currently relies on the response-size cap rather than explicit entity-expansion limits. Core should configure `fast-xml-parser` with entity processing disabled or bounded before expanding Google-sourced XML.
- Rate limit by host: one in-flight request per Google News host, a delay between requests (robots crawl-delay when published, otherwise at least one request per minute), exponential backoff on 429/5xx, cached responses, and no retry storm. The pipeline's concurrency of three is a global cap, not permission for three parallel requests to the same host.
- Send no cookies, API keys, or credentials, and store Google News as the delivery channel while resolving publisher attribution from the final observation.

No aggregator catalog API route is added. The catalog is static server-side data; exposing it would reveal host inventories without an operational need. If one is ever required, it must be `GET /api/admin/aggregator-catalog` guarded by `users.manage` via `requireAdministratorApi`, and registered in `api-route-matrix.ts` with tests.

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

### Verified AI-adapter boundaries

`src/security/ai-adapter-boundaries.test.ts` exercises the SubQ Snap, Gemma, framing,
claim-extraction, and redaction adapters with fake providers only (no live calls). It
verifies that publisher text stays in the decision state or model contents and never in
question or system instructions; that response fields outside the Zod answer schema
(provenance, review state, URLs, model identifiers) are dropped; that unoffered choices
and out-of-range probabilities are rejected; that claim spans are bounded and must be
verbatim; that an instruction-like span is rejected before becoming a claim; that
framing output accepts only schema fields; and that a configured API key appears only in
the `Authorization` header and is not echoed by typed transport errors.

Remaining adapter risks, not fixed here:

- Provider-supplied model identifiers (`subq-snap.ts` response `model`,
  `gemini-gemma.ts` `modelVersion`) are copied into provenance without a length or
  character bound; `agent_usage_records.model_identifier` is `varchar(200)`.
- Answer probability/legend maps and the SubQ decision `state` have no size cap; only
  the question set and claim spans are bounded.
- Provider error detail is truncated, not redacted, so a provider that echoes a
  credential in an error body or an unrecognized SDK error message could carry it into
  a `ModelInvocationError` message.
- `redactSensitive` redacts by key name only and does not bound string values.

## Role model and reader equivalence

Every authenticated request resolves the role from the `users` row joined to the
session, so a role or status change applies to existing sessions on the next request.
Sessions themselves never store a role.

| Role            | Reader-equivalent | Permissions                                                                                                | Intended use                                       |
| --------------- | ----------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `administrator` | No                | `users.manage`, `sources.manage`, `editorial.mutate`, `editorial.propose`, `ingestion.run`, `content.read` | Control Center, user and agent administration      |
| `editor`        | No                | `sources.manage`, `editorial.mutate`, `editorial.propose`, `ingestion.run`, `content.read`                 | Source and ingestion operations, editorial changes |
| `reviewer`      | No                | `editorial.mutate`, `editorial.propose`, `content.read`                                                    | Bounded review operations                          |
| `analyst`       | No                | `editorial.propose`, `content.read`                                                                        | Research and proposals, never direct mutation      |
| `read_only`     | **Yes**           | `content.read`                                                                                             | Readers; the default for self-registration         |

Rules enforced by tests:

- Self-registration always assigns `read_only`; no request field can choose a role
  (`registerAccountSchema` is strict), and the login response reports the stored role.
- `users.manage` is administrator-only, and every Control Center API additionally calls
  `requireAdministratorApi`, which rejects any non-administrator even if a future role
  were granted `users.manage`.
- Agent identities are not principals: agent task and definition APIs require a human
  session with a role permission, and agent headers are ignored.
- Account profile, password, feedback, export, and deletion routes derive the subject
  from the session, never from a client-supplied user identifier.

### Reader account export and deletion

- `GET /api/account/export` requires a session, uses the account rate-limit bucket, and
  returns a JSON attachment. It contains only the caller's profile (no password
  hash/salt), session metadata (no token hashes), personal-library entries, submitted
  disputes, and audit references. Each category is capped at 500 rows and reports
  `truncated`; credential columns, address hashes, and audit metadata are excluded.
- `POST /api/account/delete` requires a session, same-origin CSRF validation, the
  current password, and the literal confirmation `delete my account`. It refuses when
  the caller is the last active administrator.
- Deletion revokes every session, deletes personal-library rows, and anonymizes the
  user row: status `deactivated`, a unique `deleted-<uuid>@invalid` email, display name
  `Deleted account`, and an unusable random password hash. The audit event records the
  security effect, never the password.
- Audit events, submitted disputes, and editorial assessments are retained because
  governance requires preserving history and assessments; they continue to reference
  the anonymized user id. Anonymization is not erasure of those governed records.

## Administrative bootstrap and local recovery

No credentials are committed and no paid email or identity service is required.

- First administrator: `corepack pnpm admin:bootstrap` (interactive, local database,
  advisory-locked, refuses when an administrator already exists, audits
  `admin.bootstrap`).
- Recovery when the administrator password is lost or the account is locked: run
  `corepack pnpm admin:reset-password` on the local database. It updates the scrypt
  hash, revokes every active session for that administrator, and records
  `admin.password_reset` with the revoked count. It never prints or stores the password.
- Deactivation and session revocation remain available through the Control Center to
  any other active administrator (`PATCH /api/admin/users/[userId]/status`,
  `POST /api/admin/users/[userId]/revoke-sessions`). The last active administrator
  cannot be demoted or deactivated.
- There is no self-service email verification or password reset. If email delivery is
  added later it stays optional; the local recovery path remains the fallback.

## Verified controls and remaining risks

Verified locally with typecheck, lint, formatting, and the auth/security test suite
(including PostgreSQL integration tests). This is not independent security testing and
does not establish production readiness.

Implemented in this hardening phase:

- Same-origin validation for every mutation now applies whenever a browser sends an
  `Origin` header, in development as well as production; missing origins are rejected
  in production and opaque `null` origins are always rejected. An explicitly configured
  `ILUMINAR_APP_ORIGIN` is matched exactly, and a plaintext origin is rejected when the
  request arrived over TLS.
- Session-cookie attributes are serialized in one place (`HttpOnly`, `SameSite=Strict`,
  `Path=/`, `Max-Age`, `Secure` under production) so login and logout cannot diverge.
- Client addresses for throttling and audit hashes use the nearest proxy entry rather
  than the whole caller-controlled `X-Forwarded-For` string.
- Malformed JSON bodies return `400 INVALID_JSON` instead of a server error, and public
  auth/account routes reject bodies over 256 KiB with `413 PAYLOAD_TOO_LARGE`.
- A password change must use a different password from the current one.
- Security headers add `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`,
  `X-Permitted-Cross-Domain-Policies`, `object-src 'none'`, `frame-src 'none'`, and
  production-only `Strict-Transport-Security`; the CSP keeps `frame-ancestors 'none'`,
  `base-uri 'self'`, `form-action 'self'`, and `connect-src 'self'`.

Remaining risks and open work (not fixed here):

- CSP still needs `script-src 'unsafe-inline'` for the Next.js inline bootstrap; a
  nonce-based policy requires a request proxy.
- `X-Forwarded-For` remains caller-controlled when the app is not behind a trusted
  proxy. It is used only for throttling and audit context, never authorization.
- Client-address hashes are unsalted SHA-256; IPv4 space is brute-forceable. Use HMAC
  with a server secret if address hashes become long-lived.
- Audit events are append-only by convention in application code, not enforced by
  database grants or triggers.
- scrypt uses Node's default cost (N=16384). Raising it needs a versioned hash format
  and migration; it also increases unauthenticated CPU cost.
- Password policy enforces length (12-1024) only; there is no breach-list check, MFA,
  idle timeout, or session rotation. Sessions expire after eight hours.
- `content.read` is granted to every role, including `read_only`, and also gates some
  operational read endpoints (for example ingestion run history). If readers should
  not see operational data, introduce a separate operations permission.
- Rate limits are application-level and depend on the database; edge-level limits are
  still required for deployment.
- `pnpm audit` reports one moderate advisory in `esbuild <=0.24.2`, reached only through
  the `drizzle-kit` development dependency. It affects the esbuild development server,
  which is not run here; the package is not shipped. Revisit when a compatible
  `drizzle-kit` release updates the chain.
