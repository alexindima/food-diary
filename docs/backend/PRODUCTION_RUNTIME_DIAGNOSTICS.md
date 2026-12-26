# Production log and runtime diagnostics

## Build cache recovery

Each image matrix job first builds with its existing GitHub Actions cache.
Image publication does not export cache. If the build itself fails,
the job inspects the failed record in that job's isolated Buildx builder.
Only a terminal `failed to copy: GET` error with `BlobNotFound` for the Azure
`/actions-cache/` endpoint permits one retry. Compilation, registry, cancellation,
missing history and unrecognized errors remain failures.

The retry uses a fresh builder, `no-cache: true` and no cache import or export.
It keeps the same source, Dockerfile, tags, build arguments, provenance and SBOM.
Only the digest from a successful attempt reaches Cosign and the image receipt;
a failed retry blocks the server job. Other successful image jobs are unaffected.
The existing 30-minute matrix-job timeout bounds both attempts together.

After signing and uploading the verified receipt, a successful primary build may
export cache in a separate optional step. This uses the same warm builder and
`type=cacheonly`, never pushes an image or changes the selected digest. Backend
requests have `timeout=30s` and `ignore-error=true`; the step has its own two-minute
timeout and `continue-on-error`. Unlike a backend timeout alone, the step timeout
also bounds cache metadata enumeration and retry delays. Export is skipped after
25 minutes of core work to reserve time for cleanup within the existing job limit.
Recovered clean builds skip export. No cache failure can bypass image signing.

Do not print raw Buildx history: its error URL can contain signed cache query
parameters. The classifier emits only the retry decision and a fixed diagnostic.
Regression cases run in the existing `deploy-source.test.mjs` CI step.

## Deployment task execution

The server deployment retains one global `fooddiary-deploy.lock` through cleanup.
It sets `COMPOSE_PARALLEL_LIMIT=1` for pulls and other Compose operations on the
VPS. The primary chain verifies its backup, runs the main migration when needed,
and brings the candidate API to readiness before starting auxiliary work.

TechRadar, MailRelay, MailInbox and BugTriage run as named tasks, one at a time.
A failed backup, migration or API startup stops deployment before the auxiliary
tasks start. Changed auxiliary implementations remain a prerequisite before the
primary switch. Exact-source evidence that auxiliary build inputs are unchanged
allows their restarts after primary completion, outside the site outage. Bot and
JobManager recreation also follow primary completion. An auxiliary task failure
keeps the deploy failed after all auxiliary tasks have run; a completed primary
remains serving when a deferred auxiliary task fails.
Assets are prepared before SSR startup; HTML and service-worker manifests activate
after verified primary completion. The limit controls deployment concurrency. Running containers
keep their normal CPU scheduling.
The previous successful images and retained frontend releases remain the recovery
references; a failed rollout can leave independent services updated, so inspect
each service's actual image before an authorized roll-forward or rollback.

Task logs use a deployment-specific private directory in `/tmp` (mode `0700`),
with one `0600` log per task. The manager emits each task's log into the existing
GitHub deployment log after joining it. Successful deployments remove their
temporary logs; failures report and retain the private directory for diagnosis.
Remove that exact owned directory after incident review; do not change unrelated
temporary directories. No environment file or secret value is added to logging.

Each handover command emits elapsed seconds on stderr. The `plan` and
`auxiliary-phase` stdout streams contain only their machine-readable tokens.
Correlate these command timings and the task manager's start/finish markers;
individual Docker lines inside task logs are buffered until the task finishes.

`test_parallel_tasks.py` executes the actual remote shell with fixture commands
and deterministic gates. It covers release overlap, sequential auxiliary work,
backup/migration failures, deploy lock lifetime, log permissions and
frontend order. Run it on Linux; on Windows use a Linux Python container after
`scripts/Ensure-Docker.ps1`. The CI Wiki-focused job runs it unconditionally.

## Nginx rotation

The hardened Nginx master runs as root without `DAC_OVERRIDE`. The host's former
`create 0640 www-data adm` policy produced files that master could not reopen.
The previous managed policy used `notifempty`. When another log rotated, the
shared `USR1` also made the master try to reopen the skipped, worker-owned
files. The current policy uses `ifempty` so every existing log in the daily
rotation gets a new `0640 root adm` file before the shared `USR1` to
`fooddiary-nginx-1`. Rotation retains fourteen daily generations, including
empty files, with delayed compression and the existing prerotate hook.

Deploy copies `scripts/deploy/install_nginx_logrotate.py` and
`nginx-logrotate.conf`, installs the policy and checks logrotate syntax **before
stopping writers**. The installer accepts the observed Debian policy and the
previous or current managed policy. An unknown configuration fails without being
overwritten. An upgrade preserves the existing reviewed original backup at
`/var/lib/fooddiary/nginx-logrotate.original`. If no backup exists, it saves the
previous file with mode `0600`. The existing wildcard policy is replaced atomically.

After an authorized rollout, verify a scheduled rotation. Check that master and
workers hold the active file inodes, then confirm that fresh requests appear in
the active access logs. Check reopen errors separately for each virtual host.
Do not force all production rotations merely to check installation. The Linux
boundary test performs two rotations with separate access and error logs for
the site, Admin, Storybook, Tech Radar and disabled IDN. It checks fresh writes
to every active log, stable archive sizes and absence of reopen permission
errors. A mixed-traffic case leaves Storybook and disabled IDN error logs empty
before the second rotation. With the current policy their previous inodes
become archives and subsequent writes reach the new files. The same case
under the previous policy reproduces the errors on the skipped paths. A separate
case reproduces stale writes with the original Debian policy.

To roll back, first review the saved original and the current managed policy,
then restore only `/etc/logrotate.d/nginx`. Both older policies can reproduce a
reopen failure, so check subsequent log writes after a rollback.

## PostgreSQL error attribution

The primary `postgres` Compose service adds `sqlstate=%e` and `app=%a` to its
existing timestamp and backend PID. The default API slot, green slot,
Job Manager, migration task and readiness probe use separate static application
names. For an authorized manual `psql` session use a stable name such as
`PGAPPNAME=fooddiary-operator`. The name is set by the client, so it is an
attribution hint alongside the PID and timestamp.

For a missing-column error, look for `sqlstate=42703` and use the backend PID
to associate the error with its existing statement entry. Statement and
parameter logging settings are unchanged. SQL text can contain literal values.
Keep it out of incident reports and exports.

Check the rendered Compose setting and test a missing-column query against a
disposable database. The server prefix takes effect when the database runs
with the new Compose command. Existing client connections acquire a name
when their services connect with the updated settings. Schedule any production
database recreation explicitly.

## MailRelay lifecycle events

`infra/observability/mailrelay_docker_events.py` uses the local Docker socket
to watch `start`, `die` and `oom` for the `fooddiary` Compose project's
`mail-relay` service across container replacements. The optional
`fooddiary-mailrelay-docker-events.service` writes JSON records to journald.
Each record contains the Docker event timestamp in Unix nanoseconds, action
and container ID. The exit code is present on `die` when supplied by Docker.
An image digest is retained when the event carries a digest-pinned reference.
Raw event attributes, container logs and environments stay out of the journal.

Activation is a separate host operation. In an authorized session, install
the script at `/opt/fooddiary-observability/mailrelay_docker_events.py` and the
unit under `/etc/systemd/system/`, both root-owned. Run `systemctl daemon-reload`
and `systemctl enable --now fooddiary-mailrelay-docker-events.service`.
The ordinary deployment and observability installer leave this unit inactive.
Starting the collector leaves MailRelay running with its current settings.

Inspect the evidence with `journalctl -u fooddiary-mailrelay-docker-events.service --utc`.
Correlate by Docker timestamp and container ID with the kernel journal and
MailRelay readiness. An absent `oom` record is inconclusive if collection was
interrupted. On failure systemd restarts the collector and Docker replays up to
two minutes from its bounded event buffer. Replayed records can repeat. Use
`time_unix_ns`, `container_id` and `event` together to match duplicates. Journal
retention follows the host's policy. To stop collecting, use
`systemctl disable --now fooddiary-mailrelay-docker-events.service`.

## Automatic production MailRelay diagnostics

As described in [ADR 0068](../adr/0068-production-mailrelay-diagnostics.md),
each authorized production `Deploy` uses the selected revision to supply
`docker-compose.mail-relay-diagnostics.yml`, the collector source and the
installer. Local Compose stays unchanged. The workflow stages a separate
root-owned copy of the launcher at
`/opt/fooddiary/scripts/deploy/mail-relay-diagnostics.sh`. It leaves the
Job Manager launcher's bind mount alone. Before migration the release checks
the merged Compose model and the installed host collector with its active timer.

The existing MailRelay task uses the backend profile with the base file,
the host's `docker-compose.override.yml` when present, then the diagnostics
overlay. After database initialization it starts the isolated retention
helper first and waits up to 60 seconds. It then recreates MailRelay once
and waits up to 240 seconds for readiness. Both containers use the same
pinned MailRelay release image. Only the relay gains `SYS_PTRACE`. The helper
has no network or mail credentials. The private triage dumps and JSON reports
share a 256 MiB volatile volume with a four-file, seven-day retention policy.
Treat them as sensitive. Never upload them to CI or print them in logs.

If the helper cannot start, the existing relay stays in place. On relay
readiness failure the task attempts a plain recreation with the same release
image and waits for health again. Either failure fails the deployment.
This recovery does not roll back schema changes or a completed traffic switch.
A healthy relay stays up if collector verification fails. See the
[RabbitMQ update procedure](../../infra/observability/README.md#production-rabbitmq-updates).

For authorized manual recovery, preserve the active Compose project, release
environment, overrides and signing key mounts. From `/opt/fooddiary` use the
following command to remove diagnostics from the running relay.

```sh
docker compose --profile backend up -d --no-build --pull never --no-deps --wait --wait-timeout 240 --force-recreate mail-relay
```

Verify readiness and the outbound consumer. The helper keeps the private
`/var/lib/fooddiary/mail-relay-crashdumps` volume mounted. Retrieve authorized
evidence before releasing the last mount. Do not delete the volume during
recovery. The next production deployment enables capture again. Never induce
a production crash or send test mail to validate capture.

## Job Manager: explicit incident overlay

Default Compose and the application image still disable crash capture. The
September automatic-capture implementation was reverted after a regression.
The new overlay is **not copied or activated by normal deploys**. It changes no
job schedules, business handlers, application file-size limits or release policy.

Before enabling it, obtain the exact deployed Job Manager image digest from
trusted deployment metadata, make the reviewed script and overlay available
under `/opt/fooddiary`, and schedule a brief Job Manager recreation. Never infer
this image digest from the API's commit SHA alone. This is a production change;
preparing this repository change does not activate it.

The following commands illustrate an authorized incident session. Use the actual
reviewed digest in the existing environment; do not copy credentials or render
the full merged Compose configuration into reports.

```sh
cd /opt/fooddiary
test -n "$JOB_MANAGER_IMAGE_REF"
docker compose -f docker-compose.yml -f docker-compose.job-manager-diagnostics.yml \
  --profile full up -d --wait --no-deps job-manager-diagnostics-retention
docker compose -f docker-compose.yml -f docker-compose.job-manager-diagnostics.yml \
  --profile full up -d --no-deps --force-recreate job-manager
```

Only the diagnostic Job Manager gains `SYS_PTRACE`; it remains read-only and
unprivileged, with the normal seccomp policy. OS core dumps are disabled for this
session to avoid a second, uncontrolled copy through the host core handler. The
runtime produces a Triage dump (`DOTNET_DbgMiniDumpType=3`) and a JSON crash report.
The entrypoint sets `umask 077`; directory mode is `0700`, files are `0600`.
No file-size resource limit is imposed on normal application writes.

Artifacts can still contain sensitive stack values and native state. They are
for authorized incident responders only. Never print or attach their contents to
logs, Grafana, CI, GitHub, BugTriage or the repository. Only sanitized conclusions
belong in an audit report. Triage is data minimization, not guaranteed redaction.

## Storage, retention and failure behavior

- A dedicated Docker local tmpfs volume has a hard **256 MiB** capacity, separate
  from the application's `/tmp`, root filesystem and database volumes.
- The network-isolated retention helper keeps the mount alive across application
  exits and recreations. Stopping the last user of this volume or restarting the
  Docker daemon/host loses the volatile artifacts. Retrieve needed evidence
  promptly to restricted operator storage; this is not durable backup storage.
- At startup and every minute, the helper removes matching regular files older
  than seven days and retains the newest four matching files. A dump/report pair
  normally uses two files. Active captures can temporarily exceed the count,
  while the filesystem capacity remains the hard bound. Age cleanup can lag by
  one minute. The helper never follows symlinks or cleans other volumes.
- Full storage may prevent a useful dump; it does not limit application file
  writes. Validate the diagnostic session with the fixture before activation.
  A successfully configured session cannot guarantee capture of every native
  fault, including faults that bypass the runtime signal handler.

After a real recurrence, correlate UTC timestamp, exact image digest, exit code
and OOM flag. List only artifact names, sizes and permissions. Retrieve only the
matching pair into restricted storage outside the repository before stopping
the helper. Analyze native frames with compatible LLDB/SOS and symbols. Do not
change the runtime or base image solely because a fault mentions `ld-musl`.

To disable capture, recreate only Job Manager with the **base** Compose file and
the same deployed image, then stop/remove only the owned retention helper. Delete
the exact diagnostic volume only after verifying no investigation still needs
it. Delete retrieved copies when the investigation ends, within seven days.
No production crash should be triggered for testing.

A normal deploy also recreates Job Manager from base Compose and ends capture.
The retention helper may remain as an orphan until explicitly removed. Treat
capture as a temporary incident session and check its state after each release.

## Verification

```powershell
python -B -m unittest discover -s scripts/deploy -p test_install_nginx_logrotate.py
python -B -m unittest discover -s infra/observability -p test_mailrelay_docker_events.py
$env:FOODDIARY_RUNTIME_DOCKER_TESTS='1'
python -B -m unittest discover -s scripts/deploy -p test_runtime_diagnostics_docker.py
```

The Docker suite verifies baseline failure, repeated managed rotation, a real
synthetic native crash, actual artifacts surviving application restart, private
file modes, full diagnostic storage with independent application writes, and
age/count cleanup. Its processes contain synthetic fixture data only. CI never
uploads the diagnostic volume.

References: [Nginx signals and rotation](https://nginx.org/en/docs/control.html),
[PostgreSQL logging](https://www.postgresql.org/docs/17/runtime-config-logging.html),
[Docker event stream](https://docs.docker.com/reference/cli/docker/system/events/),
[.NET crash dump configuration](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/collect-dumps-crash),
[CoreCLR native dump implementation](https://github.com/dotnet/runtime/blob/main/docs/design/coreclr/botr/xplat-minidump-generation.md).
