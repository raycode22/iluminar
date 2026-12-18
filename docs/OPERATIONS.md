# Operations Runbook Outline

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
