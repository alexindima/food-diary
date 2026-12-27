# Backend Observability Baseline

Date: 2026-03-28
Scope: backend transport, business-flow, and operational telemetry

## Purpose

Define the first observability baseline for the backend.

## Existing Signals

The backend already had:

- request count and request duration
- unhandled request exception count
- rate-limit rejection count
- presentation operation counters and durations
- OpenTelemetry export wiring

## Distributed trace baseline

When `OpenTelemetry:Otlp:Endpoint` is configured, the primary API emits one
W3C trace across the incoming ASP.NET Core request, presentation/application
activities, Npgsql database calls, and outbound `HttpClient` calls. The same
trace propagation and Npgsql instrumentation apply to JobManager. MailRelay
and MailInbox emit ASP.NET Core server spans and Npgsql client spans; MailRelay
also propagates outbound HTTP context. With no OTLP endpoint, providers and
automatic instrumentation are not registered.

Health-check traffic under `/health` is excluded from automatic server spans.
Matched HTTP traffic is grouped by route template. Unmatched traffic uses the
single `unmatched` label; concrete IDs and attacker-controlled paths must not
be used as metric dimensions or span names.

## Trace privacy and data governance

Trace export is diagnostic processing, not a secondary analytics store. The
runtime privacy processors enforce the following deny-by-default boundary:

- URL query values and fragments are removed; outbound URLs retain only scheme,
  authority, and path;
- raw user IDs, email addresses, client IP addresses, user-agent values, and
  captured HTTP headers are removed;
- request bodies, response bodies, provider payloads, AI input/output content,
  database parameters, and database query text are removed;
- error type or stable application error code may be retained, but exception and
  application error messages, stack traces, and status descriptions are removed;
- email addresses, subjects, raw MIME, message bodies, credentials, tokens, and
  provider webhook bodies are never added to traces.

The production trace backend must enforce a maximum retention period of
**14 days**. A shorter environment-specific period is allowed; indefinite
retention is not. Changing the maximum requires a privacy and security review,
an updated data inventory, and documented deletion verification in the target
backend.

Trace read access is restricted to named production operators performing
incident response or reliability investigation. Shared accounts and anonymous
Grafana access are prohibited. Access must use the production identity control
with MFA where supported, be least-privilege and time-bounded where practical,
and be reviewed at least quarterly. Trace-backend administrative access remains
separate from ordinary read access. The operator must retain auditable access
records for at least 90 days and verify both access policy and the 14-day data
expiry before enabling production trace ingestion.

Operational evidence for a release that enables or changes tracing consists of:

- collector/backend configuration showing the active retention limit;
- an access-policy or role export showing the permitted named principals;
- a query proving that spans older than the configured limit are unavailable;
- a privacy smoke test showing that query tokens, user IDs, payload markers, and
  exception messages do not appear in exported spans.

## First Added Business-Flow Signals

The first observability expansion adds a dedicated counter for high-value business routes at the HTTP host boundary.

Metric:

- `fooddiary.api.business_flow.events`

Current tagged flows:

- `auth.register`
- `auth.login`
- `auth.refresh`
- `auth.restore`
- `auth.password-reset.request`
- `auth.password-reset.confirm`
- `auth.verify-email`
- `auth.verify-email.resend`
- `images.upload-url`
- `images.delete`
- `users.delete`

Current outcome tags:

- `success`
- `client_error`
- `server_error`

## Presentation request and security signals

Every completed MVC request is observed once by the global presentation filter.
The resource-filter path reads the final response status after MVC result
execution; the always-run result-filter path covers authorization short-circuits.
The two paths share request state so a normally executed action is never counted
twice. Controllers and authorization filters must not emit duplicate request
operation measurements.

Metrics:

- `fooddiary.presentation.operations`
- `fooddiary.presentation.operation.duration`
- `fooddiary.presentation.operation.failures`
- `fooddiary.presentation.security.decisions`

Request metrics use the bounded feature, controller, operation, and outcome
dimensions. Client failures are logged at information level; server failures
and unhandled exceptions are logged at warning level and mark the presentation
activity as failed. Security decisions are kept separate from completed request
operations and use only stable operation and outcome tags. Secrets, request
values, user identifiers, and exception messages must never be metric tags.
Requests cancelled after the client disconnects use the `cancelled` outcome and
HTTP status `499`; they do not increment presentation failure metrics or produce
warning logs.

## Telegram Mini App rejection diagnostics

`TelegramAuthValidator` emits one information-level entry for each rejected
`initData` proof: `Telegram Mini App rejected. Stage=init_data; Reason=<code>`.
Successful validation does not emit a rejection. HTTP error responses and
validation order remain unchanged.

The bounded reason codes are `missing_init_data`, `missing_bot_token`,
`invalid_auth_ttl`, `duplicate_fields`, `missing_hash`, `empty_hash`,
`hash_mismatch`, `missing_auth_date`, `invalid_auth_date`, `invalid_timestamp`,
`expired_timestamp`, `missing_user`, `invalid_user_json`, `invalid_user`, and
`invalid_user_id`. A hash mismatch alone does not establish its cause; malformed
input and an incompatible signing token can both lead to that result.

Only constant stage/reason codes are added to the log. Never attach `initData`,
received or calculated signatures, bot tokens, user fields, dynamic query-field
names, timestamp values, or parser exceptions. Existing request/trace context
provides correlation without adding identity fields.

For Loki, select the currently deployed API stream and filter with
`|= "Telegram Mini App rejected."`. These provider rejections occur before
replay consumption and account lookup in the Mini App onboarding flow; replay
or account-link failures retain their existing application diagnostics.

## Added Background Job Signals

The observability baseline now also includes stable metrics for recurring cleanup jobs in `FoodDiary.JobManager`.

Metrics:

- `fooddiary.job.execution.events`
- `fooddiary.job.processed_items`
- `fooddiary.job.failed_items`
- `fooddiary.job.deleted_items`
- `fooddiary.job.execution.duration`
- `fooddiary.job.last_success_age`
- `fooddiary.job.failure_streak`

Every recurring JobManager job runs through `JobExecutionObserver`. The stable
`fooddiary.job.name` values are owned by `JobNames`; adding a recurring job
without the observer is an architecture regression. The observer records
success, cancellation, failure, duration, processed/deleted counts, last-success
age, and failure streak where applicable.

Current outcome tags:

- `success`
- `failure`
- `partial` for mixed batch results
- `canceled`
- `disabled`

For account and orphan image cleanup, processed items include deleted and
skipped rows. Add failed items to obtain the examined total. A partial run
increments the failure streak and leaves the last success timestamp unchanged.

State dimensions:

- `fooddiary.job.name`

## AI monitoring

The API and Job Manager export `FoodDiary.Integrations` and `FoodDiary.Application.Ai`
when OTLP is configured. The Grafana dashboard **FoodDiary — AI Monitoring** keeps
the existing `fooddiary-ai-operations` UID.

- `fooddiary.ai.http.attempts` and `fooddiary.ai.http.duration` measure individual
  client calls through body reading. Inspect operation, stage (count or generation),
  model, provider, HTTP status, retry and outcome. Status 0 means no response headers.
  A successful retry records both attempts. The legacy `fooddiary.ai.requests`,
  `fooddiary.ai.request.duration` and `fooddiary.ai.fallbacks` remain available.
- `fooddiary.ai.operations` and `fooddiary.ai.operation.duration` measure interactive
  operations through reconciliation and terminal report generation through the
  committed outcome. Weekly latency starts at the scheduled slot and includes queue
  delay and retries. A retry or notification does not start a second operation.
- `fooddiary.ai.tokens` counts reported input and output by operation, model and
  trial or premium access. Counting input for a budget does not consume that metric.
  Inspect `fooddiary.ai.quota_reservations` and `fooddiary.ai.quota_rejections`
  separately from provider limits. Insufficient provider balance is terminal.
- `fooddiary.ai.weekly.reports` is a snapshot refreshed by the scheduler every
  five minutes. It covers periods ending in the last 48 hours and tracks older
  active work separately in queue counts and age. A scan exceeding 10,000 rows
  fails without publishing partial counts. Check `fooddiary.ai.weekly.sampled`
  for freshness and `fooddiary.ai.weekly.oldest` for age in seconds.
- For each local deadline the denominator includes closed paid reports with a
  sufficient snapshot, excluding cancelled reports and links to trial reports.
  Processing failures remain visible. Reports awaiting assessment are tracked as
  `unassessed`. A completion after the cutoff never improves that cutoff's numerator.
  The scheduler recomputes from current records, so withdrawals and late assessment
  can change the eligible group. Trial delay runs from trial end to publication.
- `fooddiary.ai.weekly.events` tracks committed publications, retries, failures and
  in-app delivery. `fooddiary.ai.weekly.push` tracks device acknowledgements,
  failures, deferrals and skips. An acknowledgement does not mark a report viewed.
  Counters are diagnostic. The database remains authoritative after a process crash.

Correlate attempts using the opaque operation ID in structured logs. Keep IDs out
of labels. Never include owner identities, push addresses, food data, prompts,
responses, raw exceptions or authentication material in these events.

## Added External Provider Signals

The backend also exposes catalog-provider metrics at the integrations boundary.

Metrics:

- `fooddiary.external_provider.requests`
- `fooddiary.external_provider.duration`

Current tagged dimensions:

- provider:
  - `open_food_facts`
- operation:
  - `barcode_lookup`
  - `search`
- request outcome:
  - `success`
  - `not_found`
  - `empty`
  - `stale_cache`
  - `timeout`
  - `canceled`
  - `transport_error`
  - `http_error`
  - `json_error`

Current diagnostic value:

- Open Food Facts degradation is visible without mixing expected third-party timeouts into backend problem logs
- fresh in-memory cache hits do not count as external provider requests
- stale-cache fallback is visible as graceful degradation, not a backend incident

## Added Output Cache Signals

The HTTP host now also emits output-cache observations for cache-enabled presentation routes.

Metric:

- `fooddiary.api.output_cache.events`

Current tagged dimensions:

- policy:
  - `PresentationAdminAiUsageCache`
  - `PresentationUserScopedCache`
- outcome:
  - `hit`
  - `miss`

Current diagnostic value:

- user-scoped and admin cache effectiveness is visible without inferring it from latency alone
- cache regressions after route, vary-by, or auth changes become easier to spot

## Added Database Failure Signals

### PostgreSQL performance metrics

With an OTLP endpoint configured, the API and JobManager subscribe to the
native `Npgsql` meter (Npgsql 10). This includes commands issued outside EF Core,
such as Hangfire storage operations. No PostgreSQL configuration change or
database restart is required.

| Instrument | Meaning | Prometheus name |
| --- | --- | --- |
| `db.client.operation.duration` | Completed database operations, in seconds | `db_client_operation_duration_seconds_{bucket,count,sum}` |
| `db.client.operation.npgsql.executing` | Commands currently executing | `db_client_operation_npgsql_executing` |
| `db.client.operation.failed` | Failed database commands | `db_client_operation_failed_total` |
| `db.client.connection.count` | Current idle/used connections | `db_client_connection_count` |
| `db.client.connection.max` | Sum of client connection-pool limits | `db_client_connection_max` |
| `db.client.connection.npgsql.pending_requests` | Requests waiting for a pooled connection | `db_client_connection_npgsql_pending_requests` |
| `db.client.connection.npgsql.timeouts` | Timeouts obtaining a pooled connection | `db_client_connection_npgsql_timeouts_total` |
| `db.client.connection.npgsql.create_time` | New-connection creation time, in seconds | `db_client_connection_npgsql_create_time_seconds_{bucket,count,sum}` |

Duration histograms use finite boundaries of 1, 5, 10, 25, 50, 100, 250, 500,
1000, 2500, 5000, 10000 and 30000 milliseconds, represented in seconds.
The source-controlled Backend Reliability dashboard shows latency p95/p99/mean,
operation rate, active operations, failures, connections, pool waits/timeouts
and connection-creation p95, separated by `exported_job` for the API and
JobManager. On collectors that use another resource-label mapping, adapt that
service grouping to the actual exported labels.

The metric view permits only `db.system.name` and
`db.client.connection.state` (idle/used) from Npgsql. Pool identity, connection
strings, host/port, query text, parameters and any future attributes are dropped.
Both hosts explicitly disable metric exemplars, including when an environment
default enables them: dropped attributes can otherwise survive as exemplar
filtered tags. The per-pool prepared ratio is not exported, because removing
pool identity would make that non-additive gauge ambiguous. Existing trace
privacy processors remain unchanged.

Pools are aggregated within each service. The client pool maximum is not the
PostgreSQL `max_connections` setting; one exhausted pool can have waiting
requests even when other pools are idle. These metrics do not identify
individual SQL statements or request values. They include health checks and
other driver commands, and their duration is client-observed time, not pure
server CPU time. Empty series before the first observation or without traffic
are not proof of health. Use the existing API/module latency metrics and
separate database diagnostics to investigate a particular slow operation.

After deploying the instrumented hosts and importing the repository dashboard,
perform the user journey, allow at least two exporter/scrape intervals, and
compare API latency with SQL duration, operation rate and pool waits in the same
time window. Trace or database-server diagnostics remain necessary for exact
statement attribution.

The infrastructure layer now also emits a stable counter when EF Core database commands fail.

Metric:

- `fooddiary.db.command.failures`

Current tagged dimensions:

- operation:
  - `reader`
  - `scalar`
  - `non_query`
- source:
  - EF Core command source name such as `LinqQuery` or `SaveChanges`
- error type:
  - `timeout`
  - `canceled`
  - provider exception type such as `PostgresException`

Current diagnostic value:

- PostgreSQL failures become visible without inferring them only from route-level 5xx volume
- read-path, write-path, and migration-related query failures become easier to separate
- repeated provider exceptions can be correlated quickly with deploy, schema, or infrastructure changes

## Added Email Delivery Signals

The infrastructure layer now also emits a stable counter for SMTP-backed auth email delivery.

Metric:

- `fooddiary.email.dispatch.events`

Current tagged dimensions:

- template:
  - `email_verification`
  - `password_reset`
- locale:
  - `en`
  - `ru`
- outcome:
  - `success`
  - `failure`
- error type:
  - exception type when delivery fails

Current diagnostic value:

- auth recovery incidents become easier to separate into token-generation success versus mail-delivery failure
- localized template or SMTP failures become measurable without relying only on logs
- registration, verification resend, and password reset now have an observable dependency boundary

## Mail service signals and readiness

MailRelay exposes the `FoodDiary.MailRelay` meter and activity source. Its
metrics distinguish queue, outbox, inbox, delivery, and presentation outcomes:

- `fooddiary.mailrelay.queue.events`
- `fooddiary.mailrelay.outbox.events`
- `fooddiary.mailrelay.inbox.events`
- `fooddiary.mailrelay.delivery.events`
- `fooddiary.mailrelay.presentation.requests`
- `fooddiary.mailrelay.presentation.duration_ms`

MailRelay and MailInbox expose separate liveness and readiness endpoints.
Readiness checks owned PostgreSQL state; MailRelay also checks RabbitMQ when it
is the configured backend. Queue state in PostgreSQL remains the source of
truth, so broker-only metrics are never sufficient evidence of delivery.

MailInbox exposes the `FoodDiary.MailInbox` meter and activity source at the
SMTP ingestion boundary:

- `fooddiary.mailinbox.ingestion.events`
- `fooddiary.mailinbox.ingestion.duration_ms`
- `fooddiary.mailinbox.message.size_bytes`

The only metric dimension is the bounded outcome (`success`, `failure`, or
`canceled`). Sender/recipient addresses, subject, message id, stored id, raw
MIME, and exception messages must never become metric dimensions.

Do not attach email addresses, subjects, message bodies, provider payloads, or
credentials to metric tags or traces. Correlation identifiers may be logged or
propagated, but must not be used as metric dimensions because of cardinality.

## Added Storage Boundary Signals

The infrastructure layer now also emits storage-operation telemetry for S3-compatible image handling.

Metric:

- `fooddiary.storage.operations`

Current tagged dimensions:

- operation:
  - `presign`
  - `delete`
- outcome:
  - `success`
  - `failure`
  - `validation_error`
- error type:
  - exception type when an operation fails

Current diagnostic value:

- upload-link generation failures become separable from downstream client upload issues
- delete failures during cleanup or explicit asset removal are visible without relying only on logs
- validation/config errors and provider failures can be distinguished on the storage boundary

## Why This First

This baseline gives immediately useful production signals without scattering telemetry logic across many handlers:

- auth regressions become visible quickly
- image lifecycle issues become measurable
- account deletion traffic becomes visible
- the signals stay stable even if implementation details behind the route change

## Review Guidance

When a backend change touches one of the listed flows:

- confirm the flow is still classified correctly
- confirm the expected success/failure outcomes are still meaningful
- add a new flow tag if a new critical route is introduced

## Minimum Dashboard Panels

The source-controlled starter dashboard and alert rules live in
`infra/observability/grafana/fooddiary-backend-reliability.json` and
`infra/observability/prometheus/fooddiary-backend-alerts.yml`.

At minimum, the backend dashboard should expose these panels:

- auth flow events by `fooddiary.business_flow` and `fooddiary.business_outcome`
- request latency p95 and p99 by `url.path`
- request error volume by `url.path` and `http.response.status_code`
- output cache hit/miss by `fooddiary.output_cache.policy` and `fooddiary.output_cache.outcome`
- AI request outcomes by `fooddiary.ai.operation`, `fooddiary.ai.model`, and `fooddiary.ai.outcome`
- AI quota rejections by `fooddiary.ai.operation`
- AI fallback count by `fooddiary.ai.from_model` -> `fooddiary.ai.to_model`
- cleanup job execution outcome by `fooddiary.job.name` and `fooddiary.job.outcome`
- cleanup deleted-item volume by `fooddiary.job.name`
- cleanup job duration p95 by `fooddiary.job.name`
- database command failures by `fooddiary.db.operation`, `fooddiary.db.source`, and `error.type`
- email dispatch outcome by `fooddiary.email.template`, `fooddiary.email.locale`, and `fooddiary.email.outcome`
- storage presign/delete outcomes by `fooddiary.storage.operation` and `fooddiary.storage.outcome`
- external provider outcomes by `fooddiary.external_provider`, `fooddiary.external_provider.operation`, and `fooddiary.external_provider.outcome`
- external provider latency p95 by `fooddiary.external_provider` and `fooddiary.external_provider.operation`

## First Alert Suggestions

Use these as the first production alert baseline and tune them with real traffic data.

## Reliability SLO Baseline

Use the following initial objectives for a rolling 30-day production window.
They are starting targets and must be revised from observed traffic, not silently
relaxed when an alert becomes noisy.

| Capability | SLI | Initial objective | Page threshold |
| --- | --- | --- | --- |
| Authenticated API availability | successful non-4xx requests / eligible requests | 99.9% | 5-minute server-error ratio above 2% |
| High-value read latency | p95 duration for dashboard/products/recipes/meals | below 750 ms | p95 above 1.5 s for 10 minutes |
| Critical outbox delivery | time from record creation to processed state | 99% below 5 minutes | oldest pending message above 10 minutes |
| Critical outbox correctness | dead-lettered / claimed messages | below 0.1% | any dead letter for auth, billing, or account email; otherwise above 1% for 10 minutes |
| Recurring job freshness | time since last successful execution | schedule interval plus 5 minutes | two missed expected executions |
| Recurring job reliability | successful executions / completed executions | 99.5% | two consecutive failures or failure streak above 1 |

`fooddiary.outbox.messages` and `fooddiary.outbox.processing.duration` provide
delivery outcome and processing-duration evidence.
`fooddiary.outbox.pending.oldest_age` exports the current oldest pending age in
seconds after every processor run, tagged by `fooddiary.outbox.name`. Alert on
that gauge per outbox so a blocked email provider does not hide a healthy
image-deletion queue. Pair it with the job-freshness alert: if a processor stops
running entirely, its age observation cannot refresh but the missed job remains
visible through `fooddiary.job.last_success_age`.

For job freshness, use `fooddiary.job.last_success_age` and compare each series
with that job's configured schedule. Use `fooddiary.job.failure_streak` for the
consecutive-failure page. Dashboards should display the SLO, current value,
remaining error budget, and deploy markers together.

- Auth server errors:
  trigger when `fooddiary.api.business_flow.events` with `fooddiary.business_outcome=server_error` is non-zero for 5 minutes on any auth flow.
- Auth client-error spike:
  trigger when auth `client_error` volume increases sharply versus the previous 30-minute baseline after a deploy.
- AI provider degradation:
  trigger when `fooddiary.ai.requests` has repeated non-success outcomes for 10 minutes, especially `transport_error`, `timeout`, or `http_5xx`.
- External provider degradation:
  trigger when `fooddiary.external_provider.requests` has repeated `timeout`, `transport_error`, `http_error`, or `json_error` outcomes for 10 minutes, or when non-success outcomes exceed roughly 30-50% of requests for `open_food_facts`.
- AI quota exhaustion:
  trigger when `fooddiary.ai.quota_rejections` becomes non-zero in production for 10 minutes or exceeds the normal daily baseline.
- AI fallback spike:
  trigger when `fooddiary.ai.fallbacks` exceeds the normal baseline for 15 minutes, because that usually signals primary vision-model degradation.
- Output-cache regression:
  trigger when `fooddiary.api.output_cache.events` shows an unexpected drop in `hit` ratio for `PresentationUserScopedCache` or `PresentationAdminAiUsageCache` after a deploy.
- Cleanup job failure:
  trigger immediately when `fooddiary.job.execution.events` reports `fooddiary.job.outcome=failure`.
- Cleanup stagnation:
  trigger when `fooddiary.job.last_success_age` exceeds the expected cron interval plus grace period for a cleanup job.
- Cleanup repeated failure:
  trigger when `fooddiary.job.failure_streak` stays above `0` or grows across retries for a cleanup job.
- Database failure spike:
  trigger when `fooddiary.db.command.failures` becomes non-zero for 5 minutes on production or spikes materially after a deploy.
- Email delivery failure:
  trigger when `fooddiary.email.dispatch.events` reports repeated `failure` outcomes for `email_verification` or `password_reset` over 5-10 minutes.
- Storage boundary failure:
  trigger when `fooddiary.storage.operations` reports repeated `failure` outcomes for `presign` or `delete`, or when `validation_error` spikes after a deploy.
- Request latency regression:
  trigger when p95 or p99 request duration on high-value routes regresses materially versus the previous release baseline.

## Alert Triage Links

When an alert fires, jump to these runbooks first:

- auth and login/reset/refresh issues -> `BACKEND_RUNBOOKS.md` / `Authentication Incident`
- AI degradation or quota exhaustion -> `BACKEND_RUNBOOKS.md` / `Unavailable AI Provider`
- cleanup job failures -> `BACKEND_RUNBOOKS.md` / `Unavailable PostgreSQL` or `Unavailable S3-Compatible Storage`, depending on the failing dependency
- database failure spike -> `BACKEND_RUNBOOKS.md` / `Unavailable PostgreSQL`
- email delivery failure -> `BACKEND_RUNBOOKS.md` / `Authentication Incident`
- storage boundary failure -> `BACKEND_RUNBOOKS.md` / `Unavailable S3-Compatible Storage`
- cache hit-ratio regression -> check vary-by, auth, query-shape, and route metadata before treating it as a pure performance issue
- missing traces/metrics -> `BACKEND_RUNBOOKS.md` / `Telemetry Or Exporter Outage`

## Next Observability Candidates

- database retry counters
- output-cache hit ratio for admin and user-scoped cached endpoints

## Production operational coverage

The source-controlled host collector, Grafana rules and independent public
probes are described in `infra/observability/README.md`. User API availability
uses eligible application traffic; health, telemetry ingestion and internal
Telegram bot polling are excluded so they cannot dilute user failures. Missing
runtime metrics and missed job success deadlines have separate alerts.

AI Responses requests additionally emit `fooddiary.ai.request.duration` (ms,
including retries/body reading) and validated `fooddiary.ai.tokens` with bounded
operation/model/outcome or token-type dimensions. Token-based cost estimation
uses the explicitly dated model-specific Standard short-context rates in
`infra/observability/ai-model-prices.json`, with separate unpriced usage coverage.
It remains separate from provider billing and cache/context/tier adjustments.
Transcription and token-count requests are outside these new instruments.

Infrastructure probes export numeric Docker/PostgreSQL/Redis/RabbitMQ aggregates
and verified backup age through Node Exporter's textfile collector. They never
export query text, rows, keys, message content or identities. Failed probes omit
their measurements and report failure explicitly; collector age also protects
against serving a stale file. Backup checksum validation is distinct from a
complete restore rehearsal.

Trace ingestion remains disabled following the operator's decision on
7 November 2026. Adding operational metrics does not authorize retaining traces
or weaken the privacy/access/retention requirements above.

The Telegram bot already ships console logs to Loki through Promtail. Named
HttpClient success chatter is filtered to Warning, while application diagnostic
warnings/errors remain. Intake and work discovery report fixed-name numeric
progress summaries at most once per minute: successful/failed polls, reported
mean duration and last success time. They omit messages, photos, user/chat IDs,
tokens and URLs. Intake success is reported only after persistence completes.
The Telegram dashboard and intake-stall/repeated-failure alerts use these
existing log streams; intentionally disabled discovery does not page.
