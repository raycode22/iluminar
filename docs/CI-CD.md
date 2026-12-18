# CI/CD Baseline

Start with GitHub Actions after the repository foundation is established.

Suggested pull-request checks:

- Install dependencies using the committed pnpm lockfile.
- Formatting check.
- ESLint.
- TypeScript typecheck.
- Unit tests.
- Integration tests with disposable PostgreSQL.
- Production build.
- Dependency/security scanning.

Do not deploy from pull requests by default. Staging and production deployment workflows must be added only after Cloudflare runtime validation and explicit approval. Use protected environments and scoped secrets. Never print secrets in logs.
