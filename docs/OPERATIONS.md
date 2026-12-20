# Operations Runbook Outline

> **Document scope:** this file covers local infrastructure, database, administrator, and
> deployment operations. Agent operations and the owner dashboard are specified in
> `docs/AI/OPERATIONS.md`; there is no duplicate runbook content between them.

## Operations documentation paths

- `docs/OPERATIONS.md`: PostgreSQL, migrations, credentials, administrator lifecycle,
  ingestion execution, backups, and deployment readiness.
- `docs/AI/OPERATIONS.md`: agent dashboard, owner controls, escalation, and autonomous
  operational monitoring.

Before public launch, document:

- Local setup, seed fixtures, and reset.
- Environment variable inventory and secret rotation.
- Database migration and rollback procedure.
- Backup schedule, retention, and restore test procedure.
- Queue/job retry and dead-letter handling.
- Feed/API outage, platform policy changes, and crawler disablement.
- Source onboarding/offboarding and rights/policy review.
- Analytical methodology version rollout and rollback.
- Source assessment review cadence, stale assessment handling, appeals, and corrections.
- Ownership/relationship dispute handling and Conflict Watch correction procedure.
- Coverage Gap alert review and false-positive correction.
- Security incident, credential compromise, and data deletion/retention response.
- Deployment rollback, monitoring dashboards, and alert ownership.

Do not declare production readiness until backup restoration, analytical correction workflows, and operational recovery have been tested.

## Current local procedures

### PostgreSQL

1. Copy `.env.example` to `.env`; set a unique random `POSTGRES_PASSWORD` and use the same value in `DATABASE_URL`, with host `127.0.0.1`.
2. Set restrictive file permissions (`chmod 600 .env`) and keep the file ignored by Git.
3. Start the local service with `docker compose up -d postgres`. The host port is loopback-only and TCP authentication uses SCRAM.
4. Apply migrations with `corepack pnpm db:migrate`. Test migrations from an empty disposable database before relying on them.
5. Do not remove the named database volume as part of routine restart or credential rotation. Rotate a local role password deliberately, update the ignored environment file, and recreate the container without `docker compose down -v`.

The local container's Unix-socket authentication is trusted. Anyone with access to the Docker daemon can access the local database; this is not a boundary between mutually untrusted local users.

### Administrator lifecycle

- Run `corepack pnpm admin:bootstrap` in a trusted interactive terminal to create the first administrator. The command is one-time and refuses to run when any administrator already exists.
- Run `corepack pnpm admin:reset-password` from a trusted terminal to recover an existing administrator account. It requires the account email and a new hidden password, revokes that account's active sessions, and writes an audit event.
- No HTTP endpoint bootstraps the initial administrator. Do not place administrator passwords in command arguments, shell history, source files, or chat. Restrict local database and Docker access to authorized operators.

### Ingestion execution

- Only active, validated endpoints with a completed terms review are eligible.
- `POST /api/ingestion/due` is an authenticated claim operation that creates idempotent jobs and returns short-lived lease contracts. It is not a scheduler; a future hosting-specific runner must follow the contract and enforce retries without activating sources implicitly.
- Jobs are serialized per endpoint, fenced by lease token and attempt number, recover after lease expiry, and retry with exponential delay capped at one hour. Repeated requests do not create duplicate jobs.
- Each feed and redirect hop revalidates the destination, applies robots policy, and reserves both global and endpoint request capacity. Robots failures and unsupported directives block the request. Do not route around a failed policy or activate sources to test connectivity.

## Synthetic data and safe cleanup

- Production tables must contain only ingested, human-curated, or official records. Fictional demonstration data belongs in `src/fixtures/` and appears only under `/demo`.
- Before any cleanup, inventory every table (`pg_stat_user_tables`) and search for markers such as `.example` URLs, `demo-` identifiers, and fictional/synthetic names. Classify each record as real, human-curated, synthetic, test, or unknown. Unknown records are not deleted.
- Protect the imported source directory, real articles, feed-verification history, ingestion runs, provenance, audit events, and human-reviewed records. Inactive or unreviewed real records are not synthetic.
- Record a backup before deletion, for example `pg_dump "$DATABASE_URL" -Fc -f before-cleanup.dump`, and confirm it can be listed with `pg_restore -l`.
- Run deletions only in an explicit transaction against a confirmed local database, delete dependent rows in foreign-key order, and record affected counts. Roll back if counts differ from the inventory; otherwise commit and re-run the inventory.
- The Milestone 6.1 inventory found no synthetic records in the local database, so no deletion or confirmation was required. Do not run cleanup automatically.

## Administrator bootstrap (verified against `scripts/bootstrap-admin.ts`)

Prerequisites: the local PostgreSQL database is running and `DATABASE_URL` is configured in the ignored `.env`. Run in an interactive terminal:

```sh
corepack pnpm admin:bootstrap
```

It prompts for an administrator email, display name, then a hidden password and confirmation (minimum 12 characters). Password input requires a TTY. It uses a PostgreSQL advisory lock, refuses to run if any administrator already exists, hashes with scrypt, and writes an `admin.bootstrap` audit event without recording the password. On success it prints a confirmation and you sign in through the application. There is no public registration endpoint.

Recovery:

```sh
corepack pnpm admin:reset-password
```

This prompts for an administrator email and a new hidden password, updates the hash, revokes all sessions for that account, and writes an `admin.password_reset` audit event. Both commands must be run only by an authorized local operator; no credentials are stored in the repository.
