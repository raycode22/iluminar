# Publisher Onboarding and Authorization

Publisher permission is a **human-governed process**. Iluminar never interprets feed
availability as permission, and the application does not contact publishers, send
email, or submit forms. Prepared material is not a submitted request, and a submitted
request is not an approval.

## States

Technical and legal states are separate:

| Technical                             | Legal / authorization                                |
| ------------------------------------- | ---------------------------------------------------- |
| No endpoint registered                | Not reviewed                                         |
| Endpoint registered                   | Research required                                    |
| Feed verified (`live_verified`)       | Permission requested / awaiting response             |
| Feed blocked, invalid, or unavailable | Authorized metadata / authorized licensed            |
|                                       | Restricted / declined / expired / under legal review |

Registered, technically verified, authorized, and actively collecting are never
presented as the same state.

## Procedure

1. **Identify the candidate.** Record the publisher entity, website, source type,
   languages, and geographic focus only where verified.
2. **Verify the technical endpoint.** Register the publisher-operated RSS/Atom URL
   and run `corepack pnpm operator:verify-feed --endpoint-id <uuid>`. Robots policy is
   checked first, including `Crawl-delay`. A blocked or disallowed feed ends the
   process.
3. **Research the published policy.** Record the terms URL, review date, copyright
   and content-use statements, metadata reuse, automated access, storage, display,
   excerpt, attribution, and retention constraints. Do not infer permission from the
   absence of a restriction.
4. **Record the decision without activating:**
   `corepack pnpm operator:review-source-policy --endpoint-id <uuid> --terms-url <url> --reviewed-at <date> --reviewer-label "<name>" --method <rss_metadata_only|prohibited|unclear> --approval <approved|rejected|pending> ...`
5. **Prepare a request** from the templates in this directory if permission is
   required. A human decides whether, how, and to whom to send it. Record only
   verified contact information.
6. **Record correspondence** after a human acts. In the operator interface, entries
   are private, versioned, and audit-logged. Never mark a request submitted without
   evidence.
7. **Translate an actual grant into a policy.** Only a documented permission may
   produce an `authorized_metadata` or `authorized_licensed` decision, with scope,
   restrictions, attribution, excerpt, retention, and review/expiry dates.
8. **Activate after approval:**
   `corepack pnpm operator:approve-source ...` requires a live-verified feed and an
   approved metadata-only review. Activation remains distinct from permission.
9. **Collect:**
   `corepack pnpm operator:ingest-source --endpoint-id <uuid> --idempotency-key <key>`.
10. **Review and renew.** Expired or withdrawn authorization blocks new collection.
    Suspend with `operator:set-source-state --state suspended` and require human
    review before reactivation.

## Permission scopes

- **Scope A, basic metadata:** headline, original URL, publisher identity,
  publication timestamp, author when available, feed categories/tags.
- **Scope B, additional metadata:** descriptions, language and geographic metadata,
  updated timestamps, other permitted feed fields.
- **Scope C, short excerpts:** only with explicit permission, with a recorded maximum
  length and display restriction.
- **Scope D, full content:** disabled by default, requiring explicit permission and
  documented retention, processing, and display limits.
- **Scope E, automated collection:** method, endpoint, frequency, and rate limits must
  be confirmed with the publisher.

The ingestion system enforces the approved field list. Fields outside the scope are not
stored and are recorded as withheld in article provenance.

## Withdrawal, expiry, and retention

- Expired authorization blocks new runs (`SOURCE_AUTHORIZATION_EXPIRED`).
- Withdrawal is recorded as a new policy decision; previous decisions are preserved.
- New collection stops; historical records remain subject to documented retention and
  deletion requirements.
- Reactivation requires a new human review and an unexpired authorization.

## Security

The correspondence log is operator-only behind session RBAC. Contact details and
private notes are never returned by the public source-directory API. Uploaded
documents are not executed, and correspondence text is untrusted data.
