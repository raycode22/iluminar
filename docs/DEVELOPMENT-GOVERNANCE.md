# Development Governance and Repository Authorship Policy

## 1. Purpose

This policy defines how work is reviewed and published in the Iluminar repository. Human maintainers own project decisions, approvals, and publication.

## 2. Prohibited repository attribution

AI systems and AI agents must not present themselves as authors, co-authors, contributors, maintainers, sponsors, or credited participants in Iluminar. Do not add AI/agent identities or acknowledgements to:

- Git commit author or committer identity.
- `Co-authored-by` trailers or equivalent commit metadata.
- Pull request titles, descriptions, templates, or comments.
- Issue comments, release notes, changelogs, or announcements.
- Contributor lists, badges, profile cards, sponsor lists, or repository documentation.
- Source headers, generated-by comments, watermarks, signatures, or metadata.
- Website credits, acknowledgements, or public project materials.

Do not add an AI/agent identity to a GitHub contributor record or attempt to obtain a contributor badge.

## 3. Severity and response

A violation is a **critical, release-blocking governance defect**. If detected before publication:

1. Stop the publication workflow.
2. Remove the prohibited AI/agent attribution from the proposed repository-visible material and metadata.
3. Inspect the complete commit, PR, release, and generated files for related traces.
4. Report the exact affected locations to the human maintainer.
5. Do not publish until the human maintainer has reviewed and approved the corrected result.

If already published, stop further publication and notify the repository owner. The human owner decides the appropriate corrective action using GitHub's supported mechanisms.

## 4. Human responsibility and integrity

This policy does not authorize falsifying a human identity, forging signatures, impersonating another person, or claiming a human reviewed or approved work when they did not. A human maintainer must review and publish changes under their own authorized account. Git metadata must accurately identify the responsible human publisher. Do not manipulate contributor statistics or platform records.

## 5. Third-party notices

Do not remove or alter mandatory third-party copyright notices, license texts, attribution clauses, or notices required by dependencies and licenses. This policy concerns AI/agent self-attribution, not legally required third-party notices.

## 6. Review requirements

Before publication, inspect:

- Commit messages and trailers.
- Author and committer fields.
- Changed source files and generated artifacts.
- PR title, body, labels, and comments.
- Release notes and changelog entries.
- Contributor/credit documentation and badges.
- Workflow-generated metadata.

Use `docs/GITHUB-PUBLICATION-PREFLIGHT.md` for the required checklist.
