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

## Agent identities and service access

Agents are non-human principals, distinct from owner and user identities:

- Each agent has a stable identity and task ownership recorded on every mutation.
- Agents authenticate to internal services through scoped service permissions, never as the
  owner and never with unrestricted database or infrastructure access.
- Tool grants are per task: explicit database read/write targets, allowlisted network hosts,
  parsers, and ledger writes with rate and cost limits.
- Every model output is schema-validated and policy-checked before a tool call or write.
- Agent decisions record agent identity, model/provider version, prompt and methodology
  versions, input evidence references, dimensions, rationale, and timestamp.
- Agents cannot impersonate the owner, approve their own restricted actions, or fabricate
  human approval.
- External authentication and RBAC remain the existing human systems; no new
  service-account system is implemented in this documentation milestone.
