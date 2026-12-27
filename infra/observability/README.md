# FoodDiary observability

The files in this directory are the source-controlled production baseline:

- `grafana/fooddiary-backend-reliability.json` is the backend reliability dashboard.
- `grafana/fooddiary-modules-overview.json` compares mediator operations by module
  and shows process-wide CPU, memory and GC context.
- `grafana/fooddiary-module-details.json` drills into one module's operations,
  outcomes, active work and latency, preserving the selected service/time range.
- `grafana/fooddiary-backend-alerting.yml` contains Grafana-managed rules routed
  through the production notification policy.
- `grafana/fooddiary-telegram-notifications.tmpl` formats production Telegram
  notifications in Russian, with severity, the specific condition, its last
  measurement and a public Grafana link.
- `prometheus/fooddiary-backend-alerts.yml` contains the first backend paging rules.
- `promtail-config.yaml` configures log shipping.
- `observability_report.py` produces a point-in-time host report.

Before enabling the rules, validate them with `promtool check rules` and make
sure Prometheus loads the file through `rule_files`. Import the dashboard into
the existing Grafana `Infrastructure` provider folder and select the production
Prometheus datasource.

The dashboard and alerts require the release that exports
`fooddiary_outbox_*` and `fooddiary_job_*` metrics. Absence of these series
before that release is expected; it must not be treated as a healthy zero.

## Telegram notifications

Use `{{ template "fooddiary.telegram.message" . }}` as the message of the existing
`fooddiary-telegram-alerts` receiver, with `parse_mode: HTML` and resolved
notifications enabled. Install the template as the `fooddiary.telegram`
notification template group. The production contact point is file-provisioned
in `/etc/grafana/provisioning/alerting/fooddiary-alerting.yml`; update its message
in place, preserving its token, chat ID, policies and rule groups. Provision the
template in a separate file in that same directory:

```yaml
apiVersion: 1
templates:
  - orgId: 1
    name: fooddiary.telegram
    template: |
      # Indent the complete contents of fooddiary-telegram-notifications.tmpl here.
```

Keep a restricted backup outside the provisioning directory and reload alerting
through `POST /api/admin/provisioning/alerting/reload`. A Grafana or application
restart is unnecessary. Before reload, preview the template using Grafana's
template test API, which renders without sending messages. After reload, verify
the stored template, receiver message/parse mode, enabled recovery notifications,
and unchanged rule evaluation and routing. Never export contact-point secrets
into repository files or verification logs. Roll back by restoring only the
receiver's prior message/parse mode and this template's prior provisioning file,
then reloading alerting; preserve unrelated changes made since the backup.

Active `warning` and `critical` alerts use 🟡 and 🔴. Confirmed resolved
conditions use ✅; a resolved notification with a state reason, missing measured
value, or a synthetic `DatasourceNoData`/`DatasourceError` uses ℹ️ without claiming
measured recovery. Zero is a valid value. Measurements are labelled as the last
measurement rather than a live reading. Clearing the CPU >70% rule does not
assert that the >60% warning is also clear. Clearing a dead-letter notification
does not assert that previously failed messages have been processed.

The template maps the original eight production alert titles to Russian text,
units and threshold descriptions. Generated operational rules supply Russian
`notification_title` and `summary` annotations while retaining stable internal
titles, UIDs and routing labels. Keep those descriptions synchronized when
renaming rules or changing their thresholds/pending periods. Unknown alerts
fall back to their title and summary, with a neutral recovery description.
Dynamic text is HTML-escaped. Public links are built from the alert's Grafana
path, avoiding `localhost` links without changing the server's root URL.

Infrastructure probe failures mean that a measurement could not be obtained;
they do not establish that the measured service is down. The collector records
only the fixed component and exception class in the systemd journal, never the
exception message, command or response. Correlate failures during deployment
with container health and a subsequent successful measurement.

The RabbitMQ probe gives its separate diagnostic CLI VM a 20-second total
budget, including startup, while retaining the five-second broker RPC timeout.
Only that short-lived VM uses one scheduler and one async thread via
[`RABBITMQ_CTL_ERL_ARGS`](https://www.rabbitmq.com/docs/runtime#configuring-flags);
the broker runtime is unchanged. A failed or timed-out measurement still emits
`component="rabbitmq"` success zero rather than invented queue values.
Grouped notifications show at most three active and two resolved alerts and
explicitly report omitted entries to keep Telegram messages bounded. Recipients,
evaluation, grouping and repeat intervals belong to the existing configuration.

## Module operations

The outermost `ModuleTelemetryBehavior` covers mediator requests, including
validation, transaction completion and nested mediator calls, in API and any
JobManager paths that use the shared runtime. Direct service calls, notification
handlers, jobs outside mediator and HTTP output-cache hits are not counted.
Nested operations are counted independently; durations are inclusive wall time,
not additive CPU consumption. A module appears after its first observed operation.

The existing `FoodDiary.Application.Runtime` meter exports:

- `fooddiary_module_operations_total{module,operation,outcome}`: completed calls;
- `fooddiary_module_operation_duration_milliseconds_bucket{module,operation,le}`:
  latency histogram with 13 finite boundaries from 1 ms to 30 seconds;
- `fooddiary_module_active{module,operation}`: in-flight calls.

`module` comes from the owning `FoodDiary.Application.<Module>` assembly and
`operation` from the CLR request type name; unrecognized assemblies use `Other`.
Neither request values nor result/exception messages are recorded. Outcomes are
`success`, `failure` (returned failing Result), `exception`, and `cancelled`
(OperationCanceledException with the caller token cancelled). Business failures
are displayed separately from exceptions. Histogram labels intentionally omit
outcomes to limit series growth. Existing exporter/sampling settings are unchanged.

Provision both JSON files into the existing Infrastructure dashboard directory
(`/var/lib/grafana/dashboards` in production). Their stable UIDs are
`fooddiary-modules-overview` and `fooddiary-module-details`. Choose the Prometheus
datasource and service; the production collector exposes service identity as
`exported_job`. No Grafana restart or database migration is needed. Empty data
is not replaced with a healthy zero, and latency/rate panels need multiple export
and scrape intervals after deployment. Use 7/30-day ranges for long-term trends.

Production currently has only a metrics pipeline in the Collector. These
dashboards do not imply stored SQL/HTTP traces or per-module CPU/RAM attribution.
The existing backend reliability dashboard remains the source for job/outbox
metrics, which do not yet have uniform module ownership labels.

Before deployment, run application and architecture tests and validate dashboard
queries against Prometheus. After deployment, verify the three metric families,
bounded labels, histogram buckets and the two provisioned dashboard UIDs. Compare
process CPU, working set, GC and API latency against similar-load periods; a
quiet production smoke check alone is not an overhead benchmark. Roll back the
application release to stop instrumentation; remove only these two dashboard
files to roll back their provisioning, preserving other dashboards.

## Operational coverage

`host_collector.py` runs as the short-lived `fooddiary-metrics.service`, scheduled
by its timer about once per minute after completion. It atomically replaces
`/var/lib/prometheus/node-exporter/fooddiary.prom`. Node Exporter reads that file;
its HTTP listener remains on loopback. The service has a 128 MiB memory limit,
a 55-second deadline and a fixed inventory of service/database labels.

The collector observes Docker state, resources and primary-process file
descriptors, four PostgreSQL servers, Redis
INFO counters, RabbitMQ queue totals in the MailRelay vhost, public
HTTP/TLS availability and the three existing scheduled PostgreSQL backups.
PostgreSQL probes use fixed aggregate SQL, read-only transactions and a three
second statement timeout through each container's existing local maintenance
identity. They never return SQL text, parameters, users, messages or row data.
RabbitMQ probes never read message contents. Redis probes never enumerate keys.
No database schema, authentication or application-container configuration changes
are required. The collector needs root/Docker access and is an operator service.

The RabbitMQ probe uses the MailRelay container's `MailRelayBroker__VirtualHost`
and `MailRelayBroker__QueueName`. Their defaults are `/` and
`fooddiary.mailrelay.outbound`, matching MailRelay appsettings. The probe passes
the vhost on stdin to one bounded CLI call. Queue names stay in memory.
The queue, consumer, ready and unacknowledged totals cover the selected vhost.
Only ready messages on the outbound queue count toward
`fooddiary_rabbitmq_queues_without_consumers`. Retry and dead-letter queues
have no dedicated consumer. Missing outbound topology or malformed data fails
the component and omits the measurements. Verify component success and compare
the totals with a read-only queue count after installation. Older observations
from another vhost cannot establish delivery or backlog.

Each probe exports `fooddiary_collector_component_success`; a failed probe omits
its measurements. Container state (`component="containers"`) is collected
independently of CPU/memory statistics (`component="container_resources"`). A
Docker statistics timeout therefore leaves running, health, restart and OOM
observations available. Failed inventory/inspection still omits state rather
than inventing stopped or healthy containers.

For public availability incidents, look up `fooddiary_public_probe_run` in
`journalctl -u fooddiary-metrics.service --utc` or Loki. Each run ID has one
JSON record with all four targets. Each public GET records elapsed times for
DNS, TCP, TLS, request send, first byte, response headers and response body, plus
the phase that failed. On a timeout the VPS immediately repeats the same GET
through loopback Nginx with the original host name and certificate validation.
The record includes that result under `origin`. Count failed observations by
run ID and target. The existing availability metrics and alerts use the public
result. GitHub-hosted runs record the public phases in their result artifact.

Each collection cycle requests the Docker container inventory once and shares
that result across container probes. The next cycle fetches a fresh inventory.
An inventory failure marks all dependent probes as failed while other probes
continue. Inspection and resource-statistics failures keep their own boundaries.

The container-down rule requires three minutes of measured downtime. No Data
resets that timer (`noDataState: OK`); unavailable telemetry must not start a
timer that a brief migration stop later completes. A No Data resolution does
not confirm recovery: the notification template retains its neutral state-reason
wording. Separate critical probe-failure and collector-staleness rules cover lost
measurements. No deployment-wide silence or longer outage threshold is used.

The separate last-run timestamp detects an abandoned/stuck
collector even while Node Exporter continues serving its previous file. Container
restarts are a snapshot gauge that resets on replacement; they are not a global
cumulative counter. Linux's OOM counter supplements the instantaneous container
OOM flag, which can clear after restart. CPU values are process time, memory is
working set with reclaimable inactive cache excluded, and unlimited containers
report the host memory limit supplied by Docker.

Backup verification checks the newest completed set's SHA256 manifest and size.
A corrupt newest dump never falls back to a healthy older set. This supplements
the scheduled backup script's `pg_restore --list` check; it does not claim that
a complete restore rehearsal succeeded. The age alert uses a 26-hour deadline.

`fooddiary-recording.yml` is the canonical user API recording-rule source. It
excludes health, client telemetry and internal Telegram bot-operation endpoints;
availability excludes 4xx responses. Successful observed traffic produces a zero
error ratio even before the first 5xx series exists; no eligible traffic remains
absent. Optional Prometheus paging files share these definitions. Production
notifications use the Grafana-managed rules, avoiding a second paging route.

### Production RabbitMQ updates

Production `Deploy` requires the existing root-owned host collector and active
`fooddiary-metrics.timer`. The release checks these before migrations.
After MailRelay is healthy, `scripts/deploy/install_rabbitmq_probe.py` updates
only `collect_rabbitmq` and its `run` helper using the selected release source.
It accepts the reviewed legacy definitions, identical current definitions,
or matching managed checksums. A local edit inside a managed definition
requires review. Other probes, dashboards, rules and systemd units are preserved.

The installer keeps the previous file in
`/opt/fooddiary-observability/host_collector.py.previous` with mode 0600
and atomically replaces changed code. Even on a repeat release, the one-shot
service must publish a fresh successful RabbitMQ sample with positive queue
and consumer totals. A second attempt covers a timer run already in progress.
On failure the deploy fails, restores changed code and requests a new sample.
Check the metrics timer, collector journal, working virtual host and actual
consumer before retrying. A restored pre-upgrade probe may still observe the
empty default virtual host.

### JobManager and Billing queue response

The independent `JOB_INTERVALS` inventory covers every recurring registration.
`test_job_monitoring.py` compares it with Hangfire, DI and the shipped settings.
Add the baseline and a deadline test whenever a registration changes. An active
`fooddiary_job_configured_interval_seconds` overrides that baseline. JobManager
recognizes UTC daily, hourly, minute and minute/hour step schedules. A value of
`-1` raises a configuration warning and keeps the baseline until monitoring is
extended for that cron. A value of `0` pauses deadline checks. Only the default
`billing.renewal` pause is expected. Enabling renewal requires YooKassa.

* Start with **Operational Coverage**. Check the collector and OTLP before
  diagnosing missing signals. Registration becomes ready only after Hangfire
  confirms the full inventory. When it stays at zero, check database connectivity,
  distributed lock contention and startup validation. A running container alone
  cannot establish that scheduled work or polling has started.
* The success deadline is twice the active interval plus five minutes. Prometheus
  retains three days of reference timestamps for these at-most-daily schedules.
  It uses the latest full success or explicit pause, falling back to first
  observation of the expected schedule. This survives JobManager restarts while
  Prometheus history is retained. A fresh Prometheus store starts a new grace period.
* A disabled invocation records `disabled`. A completed Billing batch with failed
  items records `partial` or `failure` and increments `fooddiary_job_failed_items_total`.
  Inspect the last failure timestamp even if a later empty poll reset the streak.
  The scheduling success timestamp only advances on complete success. Avoid
  resubmitting entire batches. The owning queue decides which items may retry.
* Check each of `food_recognition`, `recipe_moderation` and `recipe_observation`
  separately. A completed idle poll counts as progress. Failures and blocked polls
  leave the timestamp unchanged. Investigate a missing poll or an age above
  five minutes by checking provider latency, storage and claims before restarting.
  Poll health does not establish completion of every claimed task.
* The processing state is 1 for active, 0 for a disabled store and -1 for
  paused processing. The two moderation lanes read their state on every
  iteration. An explicit pause stops polling and raises a separate warning
  after five minutes. The API may continue accepting submissions during
  a pause. After resuming, confirm both polls advance and the backlog drains.
* The independent, read-only `worker_queues` probe measures the oldest
  eligible item in each queue, including during pauses. It ignores future
  retries and unexpired leases. Investigate an age above 15 minutes, current
  moderation revisions stuck in `CheckDelayed` without a retry, or three
  recognition failures in 15 minutes. Check provider availability before
  operator review. The collector only exports ages and aggregate counts.

The `billing_queues` host probe reads PostgreSQL independently of JobManager under
a three-second read-only statement timeout. Apply the Billing retry migration
before installing the probe. A probe failure omits its readings and alerts.
Only aggregate counts for `webhook`, `cancellation_email` and
`cancellation_telegram` leave PostgreSQL.

1. `fooddiary_billing_queue_overdue` counts eligible records more than five
   minutes past their due time. Scheduled backoff is excluded. Check the matching
   job, provider and queue throughput.
2. `fooddiary_billing_queue_exhausted` counts unresolved records after ten
   attempts. Check the failure cause and reconcile provider and local state before
   any operator-approved recovery. A successful later batch leaves this alert
   active while those records remain unresolved.
3. `fooddiary_billing_telegram_dispatch_uncertain` counts unconfirmed dispatches
   older than fifteen minutes. **Do not automatically retry or clear the dispatch
   marker.** Verify delivery independently and escalate ambiguous outcomes for
   manual reconciliation. Email handling continues independently.

Keep provider payloads, message contents and user or payment identifiers out of
metric labels, alerts and shared diagnostics.

New dashboards are **Operational Coverage**, **Frontend Reliability** and **AI
Provider Operations**. The Product Usage dashboard parses categories at query
time too, so old events without indexed category labels remain visible. It counts
observed navigation events, not unique users/sessions. Frontend latency/errors
can be grouped by logged build version; missing telemetry remains missing.

#### AI pilot alerts

Use **FoodDiary — AI Monitoring** to separate counting and generation attempts.
On `fd-ai-throttled` (three temporary 429s in five minutes), check the operation
and model. The weekly worker honors retry hints and limits concurrent dispatch.
For `fd-ai-sustained` (continued throttling for 15 minutes), slow or pause processing
while leaving scheduling and delivery independent. On `fd-ai-blocked` check provider
access and billing immediately. Local quota refusals do not trigger that rule.

For `fd-ai-errors` (over 5% failures with at least 20 operations in 15 minutes),
compare schema, authorization, timeout and server failures. For `fd-ai-readiness`
(over 5% late at 09:15 local time) or `fd-ai-queue` (oldest work over 15 minutes
and increasing for ten minutes), check scheduler freshness, Hangfire workers,
expired leases and provider availability. Stale samples stop readiness and
backlog alerts after 20 minutes. With scheduling enabled, fd-ai-stale checks the latest
sample across workers. If all workers disappear, check the independent job heartbeat.
Readiness includes unassessed overdue rights until confirmed insufficient. Compare the
assessed share with readiness among eligible assessed diaries. Deferred retries age from
the next attempt. Investigate fd-ai-coverage as a bounded history rejection. Affected
owners are retried on later scans without stopping other owners.
Review the pilot thresholds after observing normal traffic.

Regenerate the board and rules with `python build_config.py`, then regenerate
synthetic Prometheus cases with `python test_ai_monitoring.py`. From this directory
run `python -m unittest test_ai_monitoring` and
`promtool test rules prometheus/fooddiary-ai-tests.yml`.

AI Responses requests expose `fooddiary.ai.request.duration` in milliseconds,
including retries and body reading, with bounded operation/model/outcome tags.
Validated provider usage exposes `fooddiary.ai.tokens` by input/output type.
Histogram advice covers 100 ms through 120 seconds. `ai-model-prices.json`
records the source/date and separate confirmed rates for the configured
`gpt-6-luna` and fallback `gpt-4o` models. The cost panel joins usage to each
model's own price; unknown models remain absent and have a separate unpriced
usage panel. Rates were verified on 7 November 2026 against
[official OpenAI pricing](https://developers.openai.com/api/docs/pricing).
The estimate uses Standard short-context, uncached input/output rates. Cache
discounts/writes, long-context, premium/regional adjustments, transcription,
token-count calls and missing usage are outside it. It is not a provider invoice.
Tests use mocked providers; no paid calls are required. The pricing fixture
checks model matching, unknown models and USD-per-million units independently.

### Independent availability

Grafana evaluates the scheduled HTTP and TLS checks from the production VPS.
`.github/workflows/external-monitoring.yml` validates monitoring changes in pull
requests, including a probe run from a GitHub-hosted runner without notifications.
Operators can also run the same probes manually on the default branch. They check
the site, admin site, Grafana health and the expected unauthorized JSON response
on the public API.
Public readiness stays private at ingress. This verifies API transport/auth
response handling; PostgreSQL readiness is covered by the internal probes.
No test account or user data is required. Manual runs cache state between runs
and notify after two consecutive failures and on measured recovery.
TLS expiry below 14 days is actionable immediately. Existing GitHub Telegram
secrets supply the receiver; successful checks send no routine messages.

Cache loss restarts the two-observation grace period. Continuous monitoring of
a complete VPS outage is deferred. The VPS dashboard displays measurements from
its own probes. Manual observations are retained as GitHub artifacts for seven
days. This public repository uses standard public-repository hosted runners.

The MailInbox Docker probe uses a two-minute startup grace and checks every ten
seconds during that period. Grafana excludes its container-health sample during
the same grace. Afterward the usual three-minute critical alert threshold applies.
The container-missing and OOM alerts remain active during startup. Deploy waits
up to four minutes for Docker health before publishing frontend assets or
switching traffic.

### Validate, install and recover

Generate configuration with Python and `PyYAML==6.0.3`:

```text
python infra/observability/build_config.py
python -m unittest discover -s infra/observability -p 'test_*.py'
node infra/observability/verify.mjs
promtool check rules infra/observability/prometheus/fooddiary-recording.yml
promtool test rules infra/observability/prometheus/fooddiary-alert-tests.yml infra/observability/prometheus/fooddiary-coverage-tests.yml
promtool test rules infra/observability/prometheus/fooddiary-pricing-tests.yml
```

`verify.mjs --frontend-only` runs the focused parser regression; `--prometheus`
runs all PromQL fixtures with the pinned production-compatible Prometheus 3.3.0
image after Docker readiness. `--pricing-only` adds just the cost fixture to the
Python contracts. The wrapper lets the existing Wiki evidence runner capture
real Python/Docker executions without adding those runtimes to its shell parser.
`--slo-only` isolates the low-user-volume regression: heavy internal polling
must not satisfy either SLO alert's volume gate. The CI rule runner checks all
14 scenarios with the same pinned image and a bounded four-minute limit.
The long-window case still evaluates seven hours of traffic; short-window cases
stop after their asserted observation to avoid redundant historical evaluation.

Upload this directory to an owned staging directory on `fooddiary-prod`. Run
`python3 <staging>/install.py` to validate PromQL, Promtail syntax and dashboard
structure. Run the same command with `--apply` for the authorized rollout. The
installer preserves unrelated Prometheus jobs/rule files and the existing
Grafana contact-point/policy configuration. It adds self-monitoring scrape jobs
only for existing reachable monitoring endpoints. It restarts only Node Exporter,
Promtail and Grafana, and reloads Prometheus; application containers and databases
continue running. No trace pipeline or trace destination is enabled.

Every overwritten target has a private copy under
`/var/backups/fooddiary-observability/<UTC timestamp>/`; `manifest.json` records
the exact targets and which ones existed. To recover, stop the owned metrics
timer, restore only those recorded files (remove only newly created owned
targets), reload systemd, then reload/restart the same monitoring services.
Preserve unrelated configuration changes made after that backup. Keep the
backup private because existing operator configuration may contain credentials.
After rollout, verify all probe-success series, last-run age, Prometheus target
health, recording-rule health, Grafana rule evaluation, frontend historical
counts and application readiness separately.

Trace ingestion remains deliberately disabled by the user's decision on
7 November 2026. A future external backend must satisfy the existing trace
privacy, operator-access and maximum 14-day retention contract before ingestion.

### Primary-process file descriptors

**FoodDiary Operational Coverage** charts open file descriptors, the effective
soft `RLIMIT_NOFILE`, and the fraction of that limit in use alongside container
restart snapshots. The host collector counts entries and reads numeric limits
from Linux procfs for each monitored running container's primary process. The
probe excludes child processes and reads no descriptor targets or payloads.

`fooddiary_container_process_open_fds` and `fooddiary_container_process_max_fds`
use the same `service` and `slot` labels. The API and SSR blue and green slots
retain separate limits. An unlimited soft limit has a count but no limit or
utilization series. The probe reuses the cycle's Docker inventory and samples
descriptors independently of the CPU and memory probe. A missing or restarted
process invalidates the descriptor sample. The existing component-failure and
collector-staleness alerts cover lost telemetry.

Usage above 80% for two minutes raises a warning. Usage above 90% raises a
critical alert at the next rule evaluation. Both rules retain the service and
slot in notifications. Sampling runs about once per minute, so short spikes
can fall between samples. Compare drops in descriptor usage with the restart
snapshots when investigating exhaustion.

Base Compose sets the soft and hard `nofile` limits to 65536 for both API slots
and Job Manager. Docker applies these settings when it creates a container.
Verify the effective Compose settings and the running process limits at rollout.
Use the existing observability generation, tests and installation procedure
above to provision the dashboard and rules.

### Telegram bot diagnostics

Promtail already collects the bot's stdout/stderr under
`compose_service="telegram-bot"`. Successful named-HttpClient poll noise is
filtered to Warning; application warnings/errors remain enabled. Intake and
ready-work discovery emit numeric summaries after their first completed poll,
then at most once per minute using monotonic time. Summaries contain a fixed
loop name, success/failure counts, mean duration and last-success Unix time.
They contain no message/photo payload, user/chat ID, token or signed URL.
Counters reset after each summary; missing summaries remain missing data.

`FoodDiary Telegram Operations` shows loop progress and selected safe diagnostic
templates. Intake duration includes Telegram long polling and persistence;
discovery duration is the API work-list request, not operation completion time.
Five minutes without a successful intake summary raises an alert after a further
two minutes. More than five operational failures over ten minutes raises a
warning after two minutes. An intentionally disabled discovery loop does not
trigger absence alerts. Install these rules only after the updated bot emits
its first successful intake heartbeat. Existing notification routing is retained.
