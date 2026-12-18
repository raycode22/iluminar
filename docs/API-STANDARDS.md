# API Standards

- Document public and internal REST endpoints with OpenAPI 3.1 where appropriate.
- Validate request parameters, bodies, and external payloads.
- Use consistent error shapes, appropriate HTTP status codes, rate limits, pagination limits, request-size limits, and timeouts.
- Enforce authorization server-side; never rely on client visibility.
- Avoid leaking stack traces, SQL details, credentials, or unnecessary source content.
- Version breaking public API changes.
- Preserve source provenance, platform identifiers, publication/collection timestamps, rights metadata, and extraction versions in ingestion-related responses.
- For analytical outputs expose method version, assessed scope/period, evidence references, confidence/uncertainty, review status, sample size, denominator/time window, and known limitations as applicable.
- Distinguish verified relationship facts from attributed, disputed, alleged, historical, and unknown relationships.
- Do not expose AI draft assessments as established public classifications without required human review.
- Test endpoint contracts, authorization, pagination, and disclosure of analytical caveats.
