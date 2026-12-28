# Backend Runbooks

- [Paddle production transition](PADDLE_PRODUCTION_RUNBOOK.md)

Date: 2026-04-03
Scope: backend incident handling, Docker deploy, and operational recovery

## Purpose

This document captures the operational runbook baseline for backend incidents and deploy recovery.

Use it to reduce decision latency during incidents and to keep recovery steps reproducible across environments.

## Current Server And Deploy Baseline

Use this baseline before applying any recovery step:

- canonical server env file: `/etc/fooddiary/fooddiary.env`
- deploy workspace on server: `/opt/fooddiary`
- tracked compose file copied during deploy: `/opt/fooddiary/docker-compose.yml`
- runtime env file copied during deploy: `/opt/fooddiary/.env`
- container images pulled from `ghcr.io/alexindima/food-diary/*`
- database service inside compose network: `postgres:5432`
- distributed cache service inside compose network: `redis:6379`
- observability stack currently runs on the host through `systemd`, not inside the app compose project:
  - `grafana-server.service`
  - `loki.service`
  - `promtail.service`
- repository-tracked promtail config baseline: `infra/observability/promtail-config.yaml`
- public static directories:
  - `/var/www/fooddiary.club`
  - `/var/www/admin.fooddiary.club`

Current deploy sequence in `.github/workflows/deploy.yml`:

1. Build and push `api`, `telegram-bot`, `initializer`, and `client` images to GHCR.
2. Verify `/etc/fooddiary/fooddiary.env` exists on the server.
3. Copy the repository `docker-compose.yml` to `/opt/fooddiary/docker-compose.yml`.
4. Copy `/etc/fooddiary/fooddiary.env` to `/opt/fooddiary/.env`.
5. Pull compose and direct GHCR images on the server.
6. Stop the primary database writers (`api`, `telegram-bot`, `job-manager`), create and verify a restricted PostgreSQL backup under `/var/backups/fooddiary`, then run migrations through `docker compose --profile backend run --rm db-init update`. A failed backup restarts the existing containers before any schema change. After migration starts, preserve the backup and fix forward with compatible binaries; do not start old binaries against the split Users schema.
7. Start `api` through the `backend` profile and `telegram-bot` through the `full` profile.
8. Publish client static assets from the `client` image into `/var/www/...`.

Required server env keys for the current Docker path:

- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `MAIL_RELAY_POSTGRES_PASSWORD`
- `MailRelayBroker__Password`
- `ConnectionStrings__DefaultConnection`
- `ConnectionStrings__Redis`
- backend runtime secrets such as JWT, SMTP, S3, Telegram, and OpenAI settings

The GitHub deployment environment must also provide `SSH_KNOWN_HOSTS` containing the pinned production host entry. The deploy workflow fails closed when that entry is absent or does not match `SERVER_IP`.

Important rule:

- keep `ConnectionStrings__DefaultConnection` suitable for host-level diagnostics if needed
- but remember that containerized `api`, `db-init`, and `job-manager` are overridden to use internal compose host `postgres`

## Post-Deploy Verification

Run these checks after any production or staging deploy:

1. Confirm containers:
   `cd /opt/fooddiary && docker compose ps`
2. Confirm API readiness:
   `curl -fsS http://127.0.0.1:5000/health/ready`
3. Confirm migration step did not leave a failing one-off container:
   `docker ps -a --filter "name=fooddiary-db-init"`
4. Confirm bot is not crash-looping:
   `docker ps --filter "name=fooddiary-telegram-bot"`
5. Confirm one auth flow and one data-backed flow:
   - login or refresh
   - `GET /api/v1/products` or another high-value route
6. Confirm static sites were refreshed:
   - main site renders
   - admin site renders
7. Confirm Telegram deploy notification contains:
   - workflow
   - commit SHA
   - commit title
   - failing step if the workflow failed
8. Confirm Loki still receives container logs after the deploy:
   - `journalctl -u promtail -n 50 --no-pager`
   - `curl -sG "http://localhost:3100/loki/api/v1/label/container/values"`

## General Incident Rules

Apply these rules before using a scenario-specific runbook:

1. Stabilize first.
Do not stack risky changes during an active incident. Pause unrelated deploys, schema changes, and secret rotations until the current failure mode is understood.

2. Record exact scope.
Write down the affected environment, first observed time, current user impact, and any recent deploy or config change that likely correlates with the failure.

3. Prefer reversible actions.
If two actions can restore service, prefer the one that does not mutate persistent state irreversibly.

4. Keep evidence.
Preserve failing workflow logs, host logs, error IDs, and timestamps before restarting services or rotating credentials.

5. Close the loop after mitigation.
Every incident should leave behind one of:
   - a permanent code fix
   - a configuration change
   - a monitoring improvement
   - a runbook update

## Shared Signal Sources

During diagnosis, use these signals first:

- deploy workflow logs in GitHub Actions
- ASP.NET host logs
- PostgreSQL availability, connection, and migration state
- S3-compatible storage reachability and presign/upload behavior
- OpenTelemetry exporter or collector health
- business-flow counters documented in `BACKEND_OBSERVABILITY_BASELINE.md`
- auth and security expectations documented in `BACKEND_SECURITY_HARDENING.md`

Operational shortcut:

- if an alert already points to one of the dashboard panels or metric names from `BACKEND_OBSERVABILITY_BASELINE.md`, start there before broad log search

## Failed Deployment

Symptoms:

- deploy workflow fails
- new version is not healthy after rollout
- health checks fail immediately after app restart

Immediate actions:

1. Stop automatic retries and parallel redeploy attempts.
2. Identify the failing stage:
   - build/package
   - image pull or image mismatch
   - `db-init` migration run
   - service restart
   - static client publish
   - post-deploy health check
3. Keep the previous healthy version serving traffic if it is still available.

Diagnosis:

- Inspect GitHub Actions logs for the first failing step.
- If failure happened during `Verify server env file`, inspect `/etc/fooddiary/fooddiary.env` existence and permissions.
- If failure happened during image pull or startup, compare the GHCR image actually pulled on the server with the expected workflow commit.
- If failure happened after migration execution, inspect database state before rolling back binaries.
- If failure happened during app startup, inspect host logs for missing config, secret, binding, or dependency errors.
- If failure happened only in health checks, compare environment-specific URLs, proxy headers, and secret injection with the previous healthy deployment.
- If failure happened during static publish, verify `/var/www/fooddiary.club` and `/var/www/admin.fooddiary.club` still exist and have writable permissions.
- Compare cache hit ratio and auth business-flow outcomes before and after the deploy when the incident looks like a performance-only regression.

Recovery:

- Build/package failure:
  fix the pipeline or artifact issue and redeploy.
- Server env failure:
  restore `/etc/fooddiary/fooddiary.env`, then rerun deploy.
- Migration failure:
  switch to the failed migration runbook below.
- Startup/config failure:
  restore the last known-good configuration or redeploy the previous artifact if schema remains compatible.
- Static publish failure:
  restore writable web-root permissions or manually republish the client image contents after backend health is confirmed.
- Health-check-only failure:
  correct the environment or routing issue, then rerun deploy validation.

Exit criteria:

- target environment responds healthy
- login or another high-value flow succeeds
- no migration step remains half-understood

## Failed Migration

Primary reference:

- `BACKEND_MIGRATION_SAFETY.md`

Symptoms:

- deploy fails on `db-init update`
- app startup reports pending schema mismatch
- database errors begin immediately after schema rollout

Immediate actions:

1. Stop the rollout.
2. Do not edit already deployed migrations in place.
3. Determine whether the failure happened before, during, or after applying the migration.

Diagnosis:

- Inspect the `Deploy to server` workflow step and isolate the `docker compose --profile backend run --rm db-init update` output.
- Check `__EFMigrationsHistory`.
- Confirm the server env includes correct:
  - `POSTGRES_DB`
  - `POSTGRES_USER`
  - `POSTGRES_PASSWORD`
  - `ConnectionStrings__DefaultConnection`
- Confirm the latest `initializer` image was actually pulled before the migration run.
- Verify whether the database is:
  - still on the previous migration
  - partially changed by manual SQL or failing statements
  - already at the target migration while app rollout failed later

Recovery:

- No migration applied:
  fix the migration and redeploy.
- Migration applied successfully but app failed later:
  fix the app/deploy issue, do not roll back schema blindly.
- Migration failed mid-flight:
  prepare an explicit corrective migration or reviewed manual SQL fix, validate it, then redeploy.

Do not:

- change committed historical migration files after production exposure
- guess rollback SQL under time pressure without reviewing the exact schema state

Exit criteria:

- migration history is understood and consistent
- app and schema versions are compatible
- a follow-up action is recorded if manual SQL was required

## Unavailable PostgreSQL

Symptoms:

- API returns 5xx on most data-backed routes
- connection timeout or connection refused errors
- health checks fail after database dependency checks

Immediate actions:

1. Confirm whether the issue is total outage, network isolation, credential failure, or connection-pool exhaustion.
2. Pause non-essential admin or maintenance actions.
3. Treat migration and deploy actions as blocked until database reachability is restored.

Diagnosis:

- Verify `/etc/fooddiary/fooddiary.env` and the derived `/opt/fooddiary/.env`.
- Verify the current `ConnectionStrings:DefaultConnection` source for the environment.
- Check whether the database host is reachable from the API runtime.
- If the error came from a containerized backend service, remember the runtime host should be `postgres`, not `localhost`.
- Inspect PostgreSQL server health, disk space, max connections, and recent restarts.
- Inspect application logs for authentication failure versus transport failure versus timeout patterns.
- Check these metrics first:
  - `fooddiary.db.command.failures`
  - `fooddiary.api.business_flow.events`
  - `fooddiary.job.execution.events`
- Distinguish between:
  - read-path failures dominated by `fooddiary.db.operation=reader`
  - write-path failures dominated by `fooddiary.db.operation=non_query`
  - background or persistence-source failures via `fooddiary.db.source`
  - timeout/canceled/provider-exception patterns via `error.type`

Recovery:

- Credential/config issue:
  restore valid connection settings and restart the API host.
- Wrong compose env for PostgreSQL:
  fix `POSTGRES_DB`, `POSTGRES_USER`, or `POSTGRES_PASSWORD` in `/etc/fooddiary/fooddiary.env`, rerun `db-init`, then restart `api`.
- Database host unavailable:
  recover the PostgreSQL instance or fail over according to the environment policy.
- Connection saturation:
  reduce load, investigate long-running queries, and restart only if saturation is not self-healing.
- Short transient transport issue:
  verify whether configured EF Core retries are masking brief failures, then fix the underlying instability instead of raising retry counts blindly.

Validation after recovery:

- one read path and one write path succeed
- auth refresh or login succeeds
- error rate returns to normal
- `fooddiary.db.command.failures` returns to the normal baseline

## Docker And Image Drift

Symptoms:

- deploy succeeds partially but old behavior remains
- container starts with missing libraries or old config assumptions
- server still shows previously fixed startup errors

Immediate actions:

1. Confirm whether the right GHCR image was pulled.
2. Confirm whether compose is using `image:` from GHCR rather than a stale local build.
3. Avoid patching containers manually before drift is understood.

Diagnosis:

- On server:
  - `cd /opt/fooddiary && docker compose images`
  - `docker image ls | grep food-diary`
- Compare image creation time and digest with the GHCR artifact from the deploy run.
- Check whether the deploy log included the expected direct pulls for:
  - `api`
  - `initializer`
  - `telegram-bot`
  - `client`

Recovery:

- Pull drift only:
  rerun the deploy or pull the specific image explicitly, then restart the affected service.
- Compose drift:
  verify the latest `docker-compose.yml` was copied to `/opt/fooddiary/docker-compose.yml`, then rerun deploy.
- Local image confusion:
  remove the stale local image only after confirming the correct GHCR image is present.

Validation after recovery:

- `docker compose images` shows the expected GHCR-backed images
- the previously failing startup or migration error disappears
- deploy and health checks complete normally

## Unavailable S3-Compatible Storage

The API's current `/health/ready` requires S3 as well as PostgreSQL and distributed
cache. A storage outage can therefore fail readiness and block a rollout even when
an already running API still serves features without images. Image degradation
below describes functional impact; it does not mean readiness remains healthy.

Symptoms:

- upload URL generation fails
- image delete flow fails
- newly uploaded assets cannot be used reliably

Immediate actions:

1. Confirm whether the outage is in presign generation, upload execution, or delete operations.
2. Avoid bulk retries if the storage provider is returning sustained 5xx errors.

Diagnosis:

- Check `S3:ServiceUrl`, the public `S3:Bucket`, the distinct private `S3:StagingBucket`, region/path-style settings, credentials, and copy/delete permissions between both buckets.
- For pending recipe photos, ensure the staging bucket remains private and any lifecycle rule for short-lived raw uploads excludes `private-confirmed/`. The API and JobManager need read, write, and delete access for that prefix. The normal image cleanup job removes confirmed copies when they are no longer needed.
- If an approved version remains queued, inspect its delivery attempt and storage health. A CDN copy is retried against the same managed object key. A previous approved recipe stays visible until the new version is published.
- Verify current credential validity and whether a recent rotation occurred.
- Distinguish between:
  - backend cannot sign requests
  - client cannot upload to generated URL
  - backend cannot delete or reconcile assets later

Recovery:

- Credential/config issue:
  restore valid S3 settings and redeploy if needed.
- Provider outage:
  treat image upload as degraded and communicate limited functionality.
- Bucket/policy issue:
  restore the minimum required permissions for presign and delete paths.

Validation after recovery:

- upload URL generation succeeds
- a small allowed image uploads successfully
- delete flow succeeds for a test asset

## Unavailable AI Provider

Symptoms:

- AI-backed endpoints fail or time out
- quota or provider errors spike
- requests succeed in general but AI-specific features degrade

Immediate actions:

1. Classify whether the issue is provider outage, invalid API key, quota exhaustion, or model-level misconfiguration.
2. Keep core food-diary flows available; AI failure should not block unrelated routes.

Diagnosis:

- Check current `OpenAi:ApiKey` or equivalent provider secret source.
- Inspect host logs for auth failures, quota failures, and timeout patterns.
- Confirm whether the issue affects one environment or all environments.
- Check these metrics first:
  - `fooddiary.ai.requests`
  - `fooddiary.ai.quota_rejections`
  - `fooddiary.ai.fallbacks`
- Distinguish between:
  - quota exhaustion
  - transport failure
  - timeout
  - repeated `http_5xx`
  - repeated fallback activation on the primary vision model

Recovery:

- Secret/config issue:
  restore the key or provider settings and redeploy if required.
- Quota exhaustion:
  increase quota or temporarily reduce AI usage according to product policy.
- Provider outage:
  communicate degraded AI functionality and avoid repeated expensive retries.

Validation after recovery:

- a known AI-backed request succeeds
- non-AI flows remain healthy during and after mitigation
- AI request outcomes return to mostly `success`
- fallback and quota-rejection rates return to the normal baseline

## Authentication Incident

Symptoms:

- users cannot log in, refresh, restore, verify email, or reset password
- sudden spike in `401`, `429`, or auth flow server errors
- reports of forced logout or token invalidation

Immediate actions:

1. Identify the affected flow:
   - login
   - refresh
   - restore
   - email verification
   - password reset
   - admin SSO
   - Telegram auth
2. Check whether a secret rotation, deploy, proxy change, or rate-limit config change happened recently.

Diagnosis:

- Use business-flow counters from `BACKEND_OBSERVABILITY_BASELINE.md`.
- Check JWT, Telegram, SMTP, and SSO-related secrets depending on the failing flow.
- Verify trusted proxy configuration if rate limiting or client IP behavior changed.
- Confirm whether failures are client errors, token validation failures, or internal server errors.
- Compare:
  - `fooddiary.api.business_flow.events` for the affected auth flow
  - `fooddiary.email.dispatch.events` for `email_verification` and `password_reset` when the incident involves email-based recovery
  - request latency and request exception counters on matching routes
  - recent deploy time versus the first failure spike

Recovery:

- JWT secret issue:
  restore the intended signing secret or complete the planned hard cutover and communicate re-login requirement.
- SMTP issue affecting verification/reset:
  restore SMTP credentials and validate both mail flows.
- Rate-limit false positives:
  review trusted proxy settings and limiter configuration before loosening limits globally.
- Admin SSO issue:
  validate cache, code TTL behavior, and current admin role resolution.

Validation after recovery:

- login succeeds
- refresh succeeds
- one email-based recovery flow succeeds
- no unexpected spike remains in auth rate-limit rejections
- auth business-flow counters return to expected success/error ratios

## Telemetry Or Exporter Outage

Symptoms:

- traces or metrics disappear from dashboards
- exporter connection errors in logs
- service is healthy but observability is blind

Immediate actions:

1. Confirm whether only telemetry delivery is failing or whether the API itself is degraded.
2. Do not treat observability loss as proof of app outage without checking direct health signals.

Diagnosis:

- Check OpenTelemetry exporter endpoint, credentials, and collector availability.
- For app containers that export to a collector running on the Docker host, use
  `OpenTelemetry__Otlp__Endpoint=http://host.docker.internal:4317` and keep the
  compose `host.docker.internal:host-gateway` mapping on exporting services.
- Verify whether host logs still exist even if traces/metrics export is failing.
- Confirm whether failures began after deploy or after telemetry backend changes.

Recovery:

- exporter/collector unavailable:
  restore the collector or switch to the valid endpoint.
- credential/config issue:
  restore telemetry settings and restart the host if needed.
- container logs missing after Docker deploy changes:
  verify `promtail` is scraping Docker `json-file` logs, not only `systemd journal`.
- noisy retry loop:
  reduce exporter pressure if it risks affecting request handling.

Validation after recovery:

- traces or metrics resume
- backend request latency and error rate stay normal during recovery
- at least one auth flow, one AI flow, and one cleanup job metric appears again in the backend dashboard
- output-cache hit/miss events appear again for cache-enabled routes after representative traffic

Quick report:

- From the server, run:
  - `python3 /opt/fooddiary/infra/observability/observability_report.py`
- From a checkout with an SSH tunnel to Loki/Prometheus, override endpoints:
  - `python infra/observability/observability_report.py --loki-url http://127.0.0.1:3100 --prometheus-url http://127.0.0.1:9090`
- Treat `Auth client outcomes` as expected user/client behavior unless volume spikes unexpectedly. Investigate `Recent application problems` first for operational incidents.

## Loki Or Docker Log Ingestion Loss

Symptoms:

- Grafana Explore can query Loki, but app container logs do not appear
- `docker logs <container>` shows fresh lines, while Loki queries stay empty
- observability stack is healthy, but only host or `systemd` logs are visible

Immediate actions:

1. Confirm the issue is limited to log ingestion and not a broader app outage.
2. Do not restart application containers first if `docker logs` already shows fresh output.

Diagnosis:

- Confirm the host observability services are running:
  - `systemctl status grafana-server loki promtail --no-pager`
- Confirm Docker is still using the default JSON log driver for the app containers:
  - `docker inspect fooddiary-api-1 --format '{{json .HostConfig.LogConfig}}'`
- Confirm Docker log files exist on disk:
  - `docker inspect fooddiary-api-1 --format '{{.LogPath}}'`
- Inspect the current promtail config:
  - `sed -n '1,240p' /opt/promtail/promtail-config.yaml`
- If the config only contains `job_name: journal`, Docker logs are not being scraped.
- Check promtail service logs for Docker target discovery or Loki ingestion errors:
  - `journalctl -u promtail -n 100 --no-pager`
- Query Loki for discovered container labels:
  - `curl -sG "http://localhost:3100/loki/api/v1/label/container/values"`

Recovery:

- Restore the repository baseline config:
  - copy `infra/observability/promtail-config.yaml` to `/opt/promtail/promtail-config.yaml`
- Validate syntax before restart:
  - `/opt/promtail/promtail-linux-amd64 -config.file=/opt/promtail/promtail-config.yaml -check-syntax`
- Restart promtail:
  - `systemctl restart promtail`
- Re-check service logs:
  - `journalctl -u promtail -n 50 --no-pager`
- If old Docker log files trigger `timestamp too old` warnings from Loki, treat that as historical backfill loss, not necessarily a live-ingestion failure.

Validation after recovery:

- Loki returns container labels such as `fooddiary-api-1`
- Grafana Explore shows fresh entries for `{job="docker"}` or a specific `container=...`
- `journalctl -u promtail` shows added Docker targets and no ongoing fatal push failures

## OpenTelemetry App Metrics Missing

Symptoms:

- Prometheus target `otel-collector` is healthy
- `curl http://127.0.0.1:8889/metrics` has collector/runtime metrics but no `fooddiary_*` application metrics
- Grafana log panels work, but metric panels for backend flows, AI, storage, email, or external providers show no data

Diagnosis:

- Confirm the API container has an OTLP endpoint:
  - `docker inspect fooddiary-api-1 --format '{{range .Config.Env}}{{println .}}{{end}}' | grep OpenTelemetry__Otlp__Endpoint`
- In Docker bridge networking, do not point the container at `http://localhost:4317`; that is the API container itself.
- The production compose file maps `host.docker.internal` through `host-gateway`, so the expected host collector endpoint is:
  - `OpenTelemetry__Otlp__Endpoint=http://host.docker.internal:4317`
- Confirm the collector listens on the host:
  - `sed -n '1,160p' /opt/otel-collector/config.yaml`
  - `systemctl status otel-collector --no-pager`

Recovery:

1. Update `/opt/fooddiary/.env` to use `OpenTelemetry__Otlp__Endpoint=http://host.docker.internal:4317`.
2. Recreate the API container with the normal deploy flow or `docker compose --profile backend up -d api`.
3. Generate representative backend traffic.
4. Confirm Prometheus exposes application metrics:
   - `curl -s http://127.0.0.1:8889/metrics | grep -E 'fooddiary_(api|external_provider|ai|storage)' | head`

## Cleanup Job Incident

Symptoms:

- scheduled cleanup job stops running
- cleanup job failure alert fires
- deleted-item backlog grows unexpectedly

Immediate actions:

1. Identify the failing job:
   - `images.cleanup`
   - `users.cleanup`
2. Check whether the latest execution failed or whether the scheduler stopped enqueuing entirely.
3. Do not rerun the job repeatedly until the failing dependency is understood.

Diagnosis:

- Check:
  - `fooddiary.job.execution.events`
  - `fooddiary.job.deleted_items`
  - `fooddiary.job.execution.duration`
  - `fooddiary.job.last_success_age`
  - `fooddiary.job.failure_streak`
- Treat as a missed-run incident when:
  - a recurring cleanup job has no successful execution within one expected cron interval plus a small buffer
  - or Hangfire shows the recurring definition but no recent enqueue/execution activity
- Distinguish between:
  - scheduler issue in `FoodDiary.JobManager`
  - PostgreSQL dependency issue
  - S3 delete issue
  - data-volume regression causing long runtimes
- Review the last successful execution time and compare it with the configured cron schedule.
- Remember current cleanup execution policy:
  - `3` automatic retries
  - fail after retry exhaustion
  - no overlapping cleanup execution for the same job

Recovery:

- Scheduler not enqueuing:
  restore Hangfire/host execution and confirm recurring job registration.
- Startup verification failure:
  inspect `FoodDiary.JobManager` startup logs for missing recurring job IDs and verify Hangfire storage connectivity/permissions before retrying the host.
- Retry exhaustion:
  inspect the first failing dependency class, do not keep manually triggering the same job until the underlying database/storage/runtime issue is identified.
- Database failure:
  switch to `Unavailable PostgreSQL`.
- Storage delete issue during image or user cleanup:
  switch to `Unavailable S3-Compatible Storage`.
- Runtime regression:
  reduce batch size temporarily or pause the affected cleanup path until the data-path issue is understood.

Current poison-case behavior:

- `images.cleanup` and `users.cleanup` report deleted, skipped and failed items.
  An empty scan succeeds. If some items failed and others were deleted or
  skipped, the job records `partial` and the next scheduled scan revisits
  eligible items. If every attempt failed, the job records one `failure` and
  throws to activate the Hangfire retry policy.
- `users.cleanup` processes each account in its own transaction. The cursor
  advances past failed accounts, so a failing page cannot block later pages.
- `notifications.cleanup` checks retention again when deleting each batch.
  A concurrent read can extend retention. The job counts only rows deleted and
  fills the remaining batch capacity from still-expired notifications.
- without a valid configured successor, referenced catalog content moves to the
  reserved inactive system owner before unrelated content is deleted; see
  `PERSONAL_DATA_LIFECYCLE.md` and ADR 0054
- a conflicting reserved system-owner row is a safe failure: investigate the
  account state rather than overwriting it or disabling the foreign-key checks

Validation after recovery:

- the affected cleanup job emits a successful execution event
- deleted-item count moves again in the expected direction
- execution duration is back within the normal operating range
- `FoodDiary.JobManager` starts without recurring-job registration verification errors
- no recurring cleanup job remains in a repeated retry-exhausted state

## FoodDiary ChatGPT integration

The main API owns the public MCP tools and OAuth grants. The primary Nginx
host serves `https://fooddiary.club/api/mcp` with its protected-resource
metadata on the same host. The authorization server keeps its issuer on
`admin.fooddiary.club` and advertises `https://fooddiary.club/api/oauth/token`
as the token endpoint for the shared primary-domain setup. Existing integrations
can still exchange at `https://admin.fooddiary.club/api/oauth/token`. Consent
and saved record links use the main `fooddiary.club` browser session. The Admin
resource uses `https://admin.fooddiary.club/api/admin-mcp`.

Allow the Identity OAuth migration to complete before enabling the feature.
Retain the standalone Admin MCP settings and key pair. Set these values in
`/etc/fooddiary/fooddiary.env` before deploying the primary-domain release:

```dotenv
RecipePlugin__Enabled=true
RecipePlugin__UseAdminMcpAuthorizationServer=true
RecipePlugin__Issuer=https://fooddiary.club/
RecipePlugin__WebOrigin=https://fooddiary.club/
RecipePlugin__ClientId=fooddiary-chatgpt
RecipePlugin__RedirectUri=https://chatgpt.com/connector_platform_oauth_redirect
```

When the OpenAI portal proposes a different callback for this public app, set
`RecipePlugin__AdditionalRedirectUri` to that exact HTTPS URL before deploying.
Startup adds it to the existing public client registration alongside the
configured callback.

For that additional callback only, the configured ChatGPT client may omit
`resource`. The authorization grant is bound to the public MCP resource, and
code exchange and refresh require the validated grant for the same callback and
resource. An explicitly supplied resource still has to match. Admin MCP uses
its own authorization rules and audience.

The public client has its own resource audience and write scopes. A standalone
RecipePlugin deployment uses its own signing and encryption certificates. If
using the private Codex build, register its separate `RecipePlugin__CodexClientId`
and fixed loopback `RecipePlugin__CodexRedirectUri`.

Store a challenge issued for the new plugin at
`/var/www/fooddiary.club/mcp-primary/.well-known/openai-apps-challenge`.
The review fixture at `/var/www/fooddiary.club/mcp/review/chickpeas.png`
serves the primary host's `/review/chickpeas.png` URL. The legacy challenge
and review routes remain available through the existing tunnel.

The application accepts one public MCP resource at a time. After the switch,
public clients must authorize for `https://fooddiary.club/api/mcp`. The old
OpenAI Portal entry still points to the former audience. To roll back the
public MCP route, restore `RecipePlugin__Issuer=https://mcp.fooddiary.club/`
and redeploy through the normal release workflow.

Verify discovery, consent, both MCP writes, and both record links using a
dedicated reviewer account in the main application. Supply its credentials
through the OpenAI review form when needed. Verify the existing Admin MCP
connection can make a read using its current configuration. Keep the review
stack and the original tunnel configuration as the cutover rollback target.

### Private FoodDiary admin MCP

The main API enables the administrative MCP for one FoodDiary administrator.
In production it uses `admin.fooddiary.club` as its OAuth issuer, with the
resource `/api/admin-mcp` and the client `fooddiary-admin-codex`. OAuth consent
opens on `fooddiary.club` using the main browser session. Operation confirmation
opens on `admin.fooddiary.club` using the admin session.

Apply the API database migrations before enabling it. Add the standalone
settings to `/etc/fooddiary/fooddiary.env` and use the normal API deployment to
apply them to the active slot.

```ini
AdminMcp__Enabled=true
AdminMcp__OperatorUserId=<FoodDiary administrator UUID>
AdminMcp__Issuer=https://admin.fooddiary.club/
AdminMcp__WebOrigin=https://fooddiary.club/
AdminMcp__RedirectUri=http://127.0.0.1:38107/callback
AdminMcp__AdminOrigin=https://admin.fooddiary.club/
AdminMcp__SigningCertificatePath=/var/lib/fooddiary/data-protection-keys/admin-mcp/signing.pfx
AdminMcp__EncryptionCertificatePath=/var/lib/fooddiary/data-protection-keys/admin-mcp/encryption.pfx
```

Provide separate signing and encryption PKCS#12 certificates readable by both
API slots. Keep the passwords in `AdminMcp__SigningCertificatePassword` and
`AdminMcp__EncryptionCertificatePassword` in the deployment environment. For a
legacy environment that uses the recipe issuer for Admin MCP, omit the
standalone issuer settings and configure the operator, redirect and admin origin.

Add this entry to your personal Codex configuration. The callback URL and
listener port must match the API registration.

```toml
[mcp_servers.fooddiary-admin]
url = "https://admin.fooddiary.club/api/admin-mcp"
oauth_resource = "https://admin.fooddiary.club/api/admin-mcp"
scopes = ["admin:users:read", "admin:users:deactivate", "admin:premium:write", "admin:support:read", "admin:reports:read", "admin:smoke:run", "admin:qa:create", "admin:feedback:read", "admin:mail:read"]

[mcp_servers.fooddiary-admin.oauth]
client_id = "fooddiary-admin-codex"
callback_url = "http://127.0.0.1:38107/callback"
callback_port = 38107
```

Run `codex mcp login fooddiary-admin` after a fresh password or Google sign-in
on the main FoodDiary site with the configured administrator account. If the
consent screen asks you to sign in again, sign out of the main site, sign back
in, return to the consent tab, reload it, and select Allow. Codex keeps the MCP
configuration and refreshes five-minute access tokens while the grant is valid.
New production grants expire 30 days after consent. Other environments default
to one hour. Set `AdminMcp__GrantLifetimeMinutes` to 1 through 43200 minutes to
override the default. An increase preserves the original deadline of existing
grants. A lower limit applies on subsequent requests. Access ends early when
the linked browser session expires or is revoked, or the operator loses admin
access. Choose Reconnect in Codex or run `codex mcp login fooddiary-admin` to
connect again. For browser approval, open the link from Codex in the admin site,
check the details and confirm in the admin session. The deadline is ten minutes
for Premium and deactivation. Deactivation always requires browser approval
and revokes the target's sessions.

#### Optional direct manual Premium access

After deploying the API, an operator who wants Codex to apply grants can add
`admin:premium:apply` alongside `admin:premium:write` and `admin:users:read` in
the client scopes and reconnect once. Request `offline_access` for refresh.
Existing grants retain their permissions. This permission covers any account
including the operator. It does not authorize a payment, deactivation or
QA account creation.

1. Resolve the exact email with `find_user_by_email`. Check existing coverage
   with `get_account_support_summary` when the support scope is available.
2. Call `prepare_manual_premium_extension` with `userId`, a reason and a future
   `endsAt` including an explicit UTC offset. Check the target, expiration and
   `assignedPremiumAlreadyCoversRequestedEnd` before applying.
3. With direct permission and a request to grant access, call
   `apply_manual_premium_extension` with the returned `operationId`, the verified
   `userId` and the matching `endsAt`. Otherwise show the operator
   `confirmationUrl`. Only `Applied` indicates success. Retry with the same
   arguments or check `get_admin_operation_status` after a lost response.
   An expired or stale draft requires another review. Direct application
   records `admin.mcp.user.premium.apply` with the operation ID.

Manual Premium changes advance the account security version. For a grant
with direct permission, the API accepts a version change only if every
intervening version has a committed MCP receipt for the operator extending
their own Premium. This applies to both access and refresh. A password change,
role removal, logout of the linked session or the original grant deadline
still ends access. A new login does not extend the original grant.
Set `AdminMcp__Enabled=false` and restart the API to turn off access.

Existing OAuth grants retain their original permissions. Add the scopes to Codex
and run `codex mcp login fooddiary-admin` again to approve the new tools.
The API adds permissions only to recognized earlier Admin MCP registrations.
An earlier API expects its original permission set on startup. Restore that
set before restarting an earlier API after rollback.

- `get_registration_stats` counts retained accounts in an inclusive calendar
  range and excludes QA accounts created by Admin MCP. With no dates it counts
  today in `Asia/Tbilisi`. Pass `timeZoneId` to
  choose another zone. The result includes the inclusive start and exclusive end
  in UTC. A current-day result is partial.
- `get_registration_conversion` uses the same local dates and retained
  accounts. It reports how many accounts have confirmed email, made a
  positive completed Premium payment since registering, started a trial, or
  still have an active manual Premium grant. Each metric counts users and the
  groups can overlap. The registration dates select the cohort. Optionally
  pass an ISO 8601 instant in `registeredBeforeUtc` to include only accounts
  registered before that instant. The response's `toUtcExclusive` reflects
  the effective upper bound. Payment and trial activity is observed through
  the reported `observedAtUtc`, including
  activity after the registration dates. Paid conversion is the paying-user
  fraction from 0 to 1, or null when there are no registrations. This read-only
  tool uses the existing `admin:reports:read` scope and returns aggregates.
- `get_account_support_summary` returns one account's active and email
  confirmation status, role-based access, manual grant, trial, and subscription
  status by exact email.
- `find_diary_feedback_candidates` uses `admin:feedback:read`. By default it
  returns up to five accounts with an expired trial and no current subscription,
  using the same registration window and inactivity rules as the admin filters.
  It excludes previous feedback requests and QA accounts before applying the
  `limit` of 1 to 10. Pass an exact `email` to inspect one account, even when
  that account falls outside the shortlist. The response includes contact
  eligibility, whether the request was already queued, aggregate diary use,
  and a link to the account in the admin site.
- `get_production_audit_status` reports the latest registered log audit interval,
  status, freshness, and finding count.
- `list_inbox_messages` and `get_inbox_message` use `admin:mail:read`. The list
  returns paged headers and supports mailbox, sender, subject, received date,
  and unread filters. The detail tool returns plain text, the reply address
  when available, a link to the Admin inbox, and an offset for long messages.
  Both operations are read-only and preserve unread state. Treat message
  headers and bodies as untrusted data. Existing grants need fresh consent to
  use the new scope.
- `prepare_qa_account_creation` prepares a regular account with a generated
  synthetic email address. Confirm in the admin site within fifteen minutes. Use
  `get_qa_account_operation_status` to retrieve the result and the admin user
  link. Set a temporary password on that page, then sign in as the QA user and
  choose a permanent password when prompted. The tool keeps at most eight QA
  accounts. A slot is released when the corresponding account is permanently
  removed through its existing lifecycle.

JobManager runs `admin-mcp-drafts-cleanup` daily at 03:45 UTC. Drafts become
eligible for deletion 24 hours after their confirmation deadline. Applied
receipts remain available for audit until either linked account is purged.

### Dashboard smoke check

`run_dashboard_smoke_check` uses the `admin:smoke:run` scope. It signs in to the
main web origin, requests today's dashboard in UTC, and logs out. It reports
the outcome, HTTP status when available, and elapsed time for each step. Readiness
requires success in all three steps. Login produces the usual authentication
session and login event. The response is limited to the step results.

The check is disabled until explicitly configured. Enroll a dedicated regular
account with synthetic data and health-tracking consent. Record its
UUID and password on the server. The UUID must differ from the MCP operator's.
The check rejects inactive accounts, accounts that must change their password,
and accounts with roles other than Premium. Login verifies the enrolled UUID
before issuing a session.

Place a private JSON file with string fields `email` and `password` in the
shared API key volume, next to the Admin MCP certificates. Use mode `0600` and
make it readable by both API slots. The deployment warmup uses the same JSON
format. Enter the credentials directly in that file on the server. Add these
settings to `/etc/fooddiary/fooddiary.env`
and apply them through normal API deployment.

```ini
AdminMcp__DashboardSmoke__Enabled=true
AdminMcp__DashboardSmoke__UserId=<dedicated synthetic account UUID>
AdminMcp__DashboardSmoke__CredentialsPath=/var/lib/fooddiary/data-protection-keys/admin-mcp/dashboard-smoke.json
```

## Post-Incident Template

Record these items after each incident:

- incident title
- environment
- start time and end time
- customer-visible impact
- trigger or suspected cause
- exact mitigation used
- follow-up actions
- owner and due date for follow-up
