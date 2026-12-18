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
