# GitHub Publication Preflight

Complete this review before pushing commits, opening a PR, or publishing a release.

## Repository integrity

- [ ] `git status` reviewed; unrelated user changes preserved.
- [ ] Diff reviewed for secrets, local paths, debug output, and accidental files.
- [ ] Tests, lint, typecheck, and build commands run as applicable; results reported accurately.
- [ ] License and required third-party notices preserved.

## Authorship and attribution

- [ ] Commit author and committer fields accurately identify the responsible human publisher.
- [ ] No AI/agent identity appears in commit messages or trailers.
- [ ] No `Co-authored-by` trailer credits an AI/agent.
- [ ] No AI/agent credit, badge, contributor claim, acknowledgement, watermark, signature, or generated-by marker appears in repository-visible content.
- [ ] PR title/body/comments contain no AI/agent self-attribution.
- [ ] Release notes/changelog contain no AI/agent self-attribution.
- [ ] No attempt was made to impersonate a person or falsify review/approval.

## Approval

- [ ] Human maintainer reviewed the complete diff.
- [ ] Human maintainer explicitly approved publication.
- [ ] If any prohibited attribution was injected automatically and cannot be prevented, this workflow is not used.

A failed authorship check is a critical release blocker under `docs/DEVELOPMENT-GOVERNANCE.md`.
