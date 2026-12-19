# External News Provider Ingestion

RSS/Atom collection remains first-class. External API providers are independent
adapters that feed the same normalization, deduplication, story formation, and
provenance pipeline. They do not replace feed ingestion.

## Provider capability matrix

| Capability             | NewsAPI.org                                               | FreeNewsAPI.io                                  | NewsData.io                                                                |
| ---------------------- | --------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Adapter                | `newsapi-org.ts`                                          | `freenewsapi-io.ts`                             | `newsdata-io.ts`                                                           |
| Endpoint               | `/v2/everything`                                          | `/v1/news`                                      | `/api/2/news`                                                              |
| Credential header      | `x-api-key`                                               | `x-api-key`                                     | `X-ACCESS-KEY`                                                             |
| Primary country filter | Curated `domains`                                         | `country=ph`                                    | `country=ph`                                                               |
| Pagination             | Page number                                               | Provider cursor                                 | Provider cursor                                                            |
| Free-tier notes        | 100 requests/day, 24-hour delay, development/testing only | See provider docs; rate-limit headers respected | 200 credits/day, 30 credits/15 minutes, 10 articles/request, 12-hour delay |
| Production eligibility | Must remain development-only on the Developer plan        | Configurable; default development-only          | Configurable; default development-only                                     |

Update this table, not the ingestion architecture, when provider capabilities change.

## Environment variables

| Variable            | Purpose                                          |
| ------------------- | ------------------------------------------------ |
| `NEWSAPIORG_KEY`    | NewsAPI.org credential (never commit or display) |
| `FREENEWSAPIIO_KEY` | FreeNewsAPI.io credential                        |
| `NEWSDATAIO_KEY`    | NewsData.io credential                           |

Keys are optional at startup so the application runs without providers. A provider
with no configured key is reported as awaiting credentials and is never called.
Provider enablement and eligibility are stored in `ingestion_providers` and managed
with `corepack pnpm operator:configure-provider`.

Credentials previously shared in the repository or a conversation must be treated as
compromised. Rotate them with each provider, then place the replacements only in the
ignored local `.env`.

## Philippines-only relevance

`philippines-relevance.ts` classifies articles as `confirmed`, `probable`,
`uncertain`, or `not_relevant` using versioned, explainable signals:

- Strong: `.ph` publisher domain, named Philippine institutions, Philippine places.
- Supporting: explicit Philippines/Filipino wording, peso currency, Philippine language.
- Weak: the provider's country filter, which is never sufficient by itself.
- Negative: a foreign subject with no Philippine signal.

A `.ph` publisher alone yields at most _probable_. A passing mention of the
Philippines or of a Filipino person is not confirmation. Only `confirmed` records
enter definitive Philippine-only analytics; `probable` and `uncertain` records are
retained for human review, and `not_relevant` records are quarantined as provider
provenance without creating articles. Every assessment stores its classification,
evidence signals, confidence, classifier version, and timestamp.

## Rotation, quota, and circuit breakers

- Rotate to another provider on HTTP 429, exhausted quota, explicit rate limits,
  temporary outages, timeouts, and open circuits.
- Do not rotate on authentication failures, malformed requests, unsupported
  parameters, or invalid provider responses; those require an operator fix.
- Track requests, credits, remaining quota, reset time, cooldown, consecutive
  failures, and last success in `provider_quota_snapshots` and
  `provider_collection_state`.
- A configurable reserve portion of quota is kept for retries and operational checks.
- After the failure threshold the circuit opens for a cooldown, then permits a
  half-open attempt. Success closes it; failure reopens it with a longer cooldown.
- Retries use exponential backoff with jitter and a cap. There is no infinite rotation.
- Never create extra accounts or keys to evade provider quotas.

## Collection and scheduling

`corepack pnpm operator:collect-provider --provider <key>` performs one controlled
collection. It uses the stored cursor and incremental window, persists the next
cursor and last successful window, and refuses to repeat an empty window. RSS/Atom
schedules remain independent. No autonomous scheduler is configured.

## Persistence and provenance

Provider articles are normalized into the existing article contract and deduplicated
by canonical URL, fingerprint, provider identifier, headline similarity, publisher,
and timestamp. Every provider retrieval is preserved in
`provider_article_provenance` with publisher name/domain, disposition, relevance,
and raw payload. Duplicate provider results do not create duplicate articles or
imply independent reporting. Only metadata and short permitted excerpts are stored;
publisher pages are never fetched as a fallback.

## Monitoring

`/operations/providers` and `GET /api/providers` show provider health, enablement,
environment eligibility, last success and failure, requests/credits, remaining quota,
reset time, discovered/accepted/rejected/duplicate counts, relevance outcomes,
circuit state, and separate RSS/Atom collection. API keys never appear in the UI,
logs, API responses, or error messages.

## Error recovery

1. `AUTHENTICATION_FAILED`: rotate the provider credential locally, then re-enable.
2. `RATE_LIMITED` or quota exhausted: wait for the reset window; the scheduler rotates.
3. `INVALID_PROVIDER_RESPONSE`: inspect the provider status or documentation; no retry storm.
4. Open circuit: wait for cooldown, then run a single half-open collection.
5. No credentials: leave disabled until replacements are configured.
