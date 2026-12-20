# Evidence Ledger

Status: proposed foundational specification. No ledger implementation exists yet.

## Purpose

Every consequential analytical decision must be traceable to evidence. The ledger is
append-only: evidence is superseded or marked inaccessible, never silently edited or
deleted.

## Evidence record

| Field                               | Meaning                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                | Stable ledger identifier                                                                                                                                           |
| `claimId` / `propositionId`         | The claim or proposition it addresses                                                                                                                              |
| `url` / `documentReference`         | Original location                                                                                                                                                  |
| `sourceIdentityId`                  | Publisher, agency, institution, or record owner                                                                                                                    |
| `originatingOrganization`           | Organization that produced the material                                                                                                                            |
| `evidenceType`                      | Primary document, official record, direct statement, independent reporting, research publication, expert commentary, opinion, social media, user submission, other |
| `publishedAt`                       | Publication time when available                                                                                                                                    |
| `retrievedAt`                       | Retrieval time                                                                                                                                                     |
| `excerpt` / `permittedMetadata`     | Short permitted excerpt or metadata only                                                                                                                           |
| `relation`                          | Supports, contradicts, qualifies, inconclusive                                                                                                                     |
| `independenceGroupId`               | Shared origin/dependency group                                                                                                                                     |
| `verificationStatus`                | Unverified, verified, disputed, inaccessible                                                                                                                       |
| `availabilityStatus`                | Available, archived, removed, paywalled, blocked                                                                                                                   |
| `methodologyVersion`                | Assessment method                                                                                                                                                  |
| `agentIdentity` / `modelVersion`    | Producer of the ledger entry                                                                                                                                       |
| `decisionReferences`                | Decisions using this evidence                                                                                                                                      |
| `supersedesId` / `correctionReason` | Revision chain                                                                                                                                                     |

## Dependency and independence

- Copies of one press release form one independence group.
- Syndicated articles and wire copies inherit the origin's dependency.
- Shared ownership is a documented relationship, not an assumption from identical text.
- A source repeating another source is not independent corroboration.
- Original provenance is preserved even when normalized evidence is shared.

## Retention

Metadata and permitted excerpts only. Full copyrighted content is retained only with an
established legal basis. Access restrictions and publisher terms govern retention.
