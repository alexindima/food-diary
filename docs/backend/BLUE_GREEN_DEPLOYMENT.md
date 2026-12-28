# API and SSR release handover

The implementation is governed by [ADR 0060](../adr/0060-single-host-blue-green-deployment.md).
The entrypoint remains `.github/workflows/deploy.yml`; run helpers under its
existing exclusive `/var/lock/fooddiary-deploy.lock`. Production lives at
`/opt/fooddiary`. Do not run a second deployment controller concurrently.

The deployment runs `python3 scripts/deploy/configure_service_environment.py`
after preparing `.env`. This generates private `.env.mail-relay`,
`.env.mailrelay-init`, `.env.mail-inbox` and `.env.telegram-bot` files containing
each supporting service's own settings. Run the same helper after changing
`.env` before a manual Compose startup or recreation of these services.

## Weekly nutrition analysis

Deploy copies the six public settings in [weekly-analysis.production.env](../../scripts/deploy/weekly-analysis.production.env)
to `/opt/fooddiary/.weekly-analysis.env`. Only the two API slots and JobManager
load this optional file. A local checkout keeps the feature off by default.
The production rollout covers eligible Premium and trial accounts. Analysis
requires separate consent. A ready report can generate an in-app notice.
Push also requires an opt-in and an active subscription to push notifications.

Keep both UTC admission dates fixed across deployments. The server's `.env`
takes precedence, so operators can pause processing with
`WeeklyNutritionAnalysis__ProcessingEnabled=false`. Apply overrides through the
normal release process and verify the active API and JobManager after recreation.
See [weekly analysis rollout and recovery](../BACKEND_MODULE_MAP.md) for the
other independent controls. Never put credentials or individual IDs in the public file.

## Start a production release

Open **Actions → Deploy → Run workflow** in GitHub and select the `master`
branch. Pushes to `master` run `CI Tests` automatically. Starting the production
deployment requires the explicit **Run workflow** action.

Leave `commit_sha` blank to release the most recent commit in `master` history
with a successful `CI Tests` run triggered by a push to `master`. To release
a specific eligible commit, enter its full 40-character SHA. The workflow
uses that source SHA for the build and deployment. Keep `mode` set to `auto`
for routine releases, or choose `maintenance` for the cases below. Follow the
run to completion and verify application health for the selected release.

## Automatic decision

Preflight queries the pinned candidate Initializer with `list` and the live
PostgreSQL `__EFMigrationsHistory` in read-only mode. Exact matching ID sets allow
overlap after the first managed deployment with an unchanged API contract
fingerprint or a source-attested backward-compatible contract comparison.
Pending IDs and changed auxiliary implementations select maintenance unless the
exact transition has the reviewed approval described below. Unknown database IDs, changing history, unavailable dependencies,
unexpected active slots or inconsistent state block deployment before mutation.

The first installation uses maintenance to replace the unverified legacy API
and establish the SignalR backplane and Nginx affinity/drain configuration. It
has the normal coordinated restart window once. Subsequent migration-free
releases use overlap. Set the manual Deploy workflow's `mode` to `maintenance`
for a reviewed breaking internal contract or Nginx image upgrade. Version public
breaking APIs for old clients; selecting maintenance does not update old tabs.

All images retain same-source signed-digest verification. CI computes the Git
tree identity of the complete API integration snapshot directory, including
`openapi-full-contract.json`, payload/error and focused behavior contracts. A
changed fingerprint can overlap without pending migrations when the canonical
API comparison reports zero breaking changes and zero behavioral restrictions.
The runner reads only the deployed SHA and contract fingerprint, verifies them
against Git, and attests the result from a clean authorized source checkout.
The host rejects a changed baseline instead of using stale evidence.
An unknown or incompatible comparison retains maintenance. New static HTML
activates only after the candidate API and SSR pass the actual proxy checks.
Contract comparison still requires semantic backwards-compatibility review; it is
not proof about authentication, cache or job behavior. Component builds are not skipped.

## Slots and publication

### Planned maintenance responses

Before stopping primary writers, `begin-maintenance` atomically routes both API
slots, SSR and hub affinity to a loopback-only Nginx responder on port `5091`.
It returns HTTP `503`, `Retry-After: 30`, `Cache-Control: no-store` and the fixed
JSON body `{"error":"maintenance"}`. Static frontend assets remain available.
Port `5091`, like probe port `5090`, must not overlap custom API/SSR bindings.
No new public listener is added.

The controller verifies the 503 through the real proxy and drains preceding
Nginx workers before the workflow stops writers. Existing requests can finish
within the existing bounded drain. Before waiting, the controller requests
reconnect-permitted closure of the previous API's real-time connections through
its private deployment control. This avoids waiting 210 seconds for an idle hub.
An older API without that control retains the existing bounded drain.
After candidate readiness and SSR warmup, the ordinary verified switch removes
maintenance. The private plan records `reasons`, `pendingMigrations`,
`maintenanceStartedAt`, `maintenanceEndedAt` and `maintenanceDurationSeconds`.
Reasons and the measured interval are emitted in Actions logs. The interval
includes enabling/draining maintenance through a successful proxy verification,
not an inferred exact duration of all client failures.

The real-time control runs before forwarded-header processing. It accepts only
host-local POSTs (raw loopback or an explicitly configured private Docker host
gateway), a local Host and an exact current-source header. Browser Origins and
all forwarding headers are rejected. It reports source/state/counts only.
`RequestClose` permits reconnect; security-driven terminal hub closes remain
unchanged. Pre-migration recovery resumes hub admission before restoring ingress.
All three browser hub clients keep capped retries through a long maintenance
window; logout still stops their connections.

An empty verified pending-migration inventory skips the initializer update.
The backup and maintenance-readiness checks still run, and the migration/recovery
phase barriers remain enforced.

Backup failure before migration restarts previously running writers, waits for
their readiness, then restores routing. After a migration attempt, failures keep
or reestablish 503 routing and require forward recovery; old images are never
automatically restarted. Inspect the saved plan before starting another release.

Recovery leaves writers that are already running untouched. Stopped writers are
resolved to one existing Compose container each and started by container ID;
this preserves their old image without re-running removed `db-init` containers.
An absent or ambiguous container identity stops automatic recovery.

### Reviewed overlap exceptions

`scripts/deploy/overlap-approvals.json` is empty by default. A reviewed exception
can permit online migration, changed auxiliary implementations and/or a changed
contract outside the automatic path. SQL safety is never inferred from keywords
or API compatibility results.
Add an entry with these fields:

```json
{
  "fromSha": "<full previous deployed commit SHA>",
  "toContractSha": "<candidate integration snapshot Git tree SHA>",
  "migrations": {"<pending migration ID>": "<reviewed source SHA256>"},
  "review": "<source-controlled review/test evidence reference>",
  "bidirectionalCompatibility": true
}
```

The review must establish compatibility of old/new API, workers and frontend,
including staged frontend assets, activation after the verified API switch, rollback to the old API
against the migrated database, and partial migration failure. Prefer bounded,
transactional data-only updates or reviewed expand migrations; destructive
changes continue to require maintenance. An empty `migrations` object permits
only an exact contract transition with no pending migrations.

Calculate each migration digest with `release_compatibility.migration_hash`,
which binds both implementation and Designer files and normalizes CRLF to LF.
The workflow validates the policy against the authorized source SHA, contract
tree and source hashes before producing `.deploy-overlap.json`. Host preflight
requires the exact current candidate SHA, previous deployed SHA and complete
pending migration ID set. A stale candidate attestation blocks preflight;
unmatched reviews keep maintenance. Approval never overrides explicit
maintenance, bootstrap, invalid database history, slot/readiness, Nginx image
or capacity safeguards.

Approved online migrations run after verified backup and before candidate
startup while the previous API keeps serving. An initializer failure prevents
candidate publication; the old API remains running on the reviewed compatible
database. Online migration does not authorize automatic schema downgrade.

| Slot | API service / host port | SSR service / host port | SSR API origin |
| --- | --- | --- | --- |
| Blue | `api` / `5000` | `client-ssr` / `4000` | `http://api:5000` |
| Green | `api-green` / `5001` | `client-ssr-green` / `4001` | `http://api-green:5000` |

Slot ports bind IPv4 loopback. `API_PORT`, `API_GREEN_PORT` and `SSR_GREEN_PORT`
may customize the corresponding ports; actual Compose bindings are validated.
The bot must use the stable HTTPS ingress, never a slot's Docker hostname.
Both APIs share the existing Redis and DataProtection volume. Job workers keep
their single service instances and are replaced after candidate API readiness.
Preflight rejects drift between the explicit slot configurations, except for
validated bindings, profiles and matching SSR origins/dependencies.
Private host overrides must apply shared API environment and host aliases to
both `api` and `api-green`; API-only overrides deliberately fail this check.

`scripts/deploy/blue_green.py` warms and checks the candidate API's exact SHA/tag,
then changed auxiliary implementations run one at a time before candidate SSR.
When auxiliary source/build inputs are unchanged against the exact baseline,
their restarts run after primary completion. Bot and JobManager recreation also
follow primary completion. Every auxiliary failure still fails the overall run;
a failure after primary completion leaves the verified new primary serving.
Assets are staged and retained before entering maintenance, with current HTML
and service-worker manifests unchanged. After primary completion, explicit
activation atomically switches the two sites to their validated staged releases.
SSR health and `/explore`
warmup must pass before Nginx can route requests to it.
The `/explore` cold render has a separate 30-second request timeout and a
90-second retry window for timeouts and non-200 responses, both at SSR startup
and before a switch or interrupted-switch retry. An in-flight request can finish
after that window, so the total wait is bounded by 120 seconds. The controller
logs successful warmup duration and reports a specific SSR warmup failure when
the window expires. Ordinary readiness/version probes retain their five-second
request timeout; redirects remain rejected and only HTTP 200 permits handover.

### Authenticated dashboard warmup

Dashboard warmup is enabled by a private `/etc/fooddiary/dashboard-warmup.json`
file owned by the deploy user with mode `0600`. Keep the file on the host,
outside the repository, Compose environment and CI. It contains `email` and
`password` for a dedicated regular synthetic account with health-tracking
consent and no real user data. Provision the account and its consent separately.
A missing file keeps dashboard warmup disabled.

The handover logs in on the candidate's IPv4 loopback port through the normal
browser login route, fetches the dashboard and revokes its session through
logout. Credentials and cookies stay in the probe process. The probe rejects
redirects and reports only outcomes and elapsed time. A transient HTTP 5xx from
the dashboard allows one retry in the same session. The login socket timeout is
60 seconds to allow a cold candidate to authenticate while the current slot is
still running. Logout uses 10 seconds, and each dashboard request uses 30 seconds.

During overlap, the dashboard must return 200 before Nginx switches traffic.
During maintenance, the deployment restores and verifies ingress first. The
warmup runs after the release is recorded as complete and reports failures as
warnings. A warmup primes shared code paths and database access for the new API
process. The synthetic dashboard response stays scoped to the synthetic user.

The generated `nginx/sites-enabled/00-fooddiary-upstreams.conf` is atomically
replaced in the existing directory mount. Its checked-in blue default supports
local Compose bootstrap. Deployment deliberately never uploads that default over
the host's active routing. Before uploading vhosts, a locked bootstrap step
creates the blue route only if no route or managed state exists; failed initial
preflight therefore leaves restartable ingress configuration. A loopback-only Nginx listener on port `5090` verifies
the selected API version/readiness and SSR through the actual proxy. Public
`/internal/version` stays denied; do not expose the probe listener externally.
The private listener sends `Host: localhost` upstream. Nginx upstream group names
contain underscores and must not become API request hostnames.

Before each configuration check and reload, the controller makes existing active
`*.log` files root-owned. Their modes, groups and archives remain unchanged.
Rotation and Nginx can hand files to the workers, while the hardened root master
does not have `DAC_OVERRIDE`; preparing only at the final switch is too late for
maintenance activation or recovery. Initial bootstrap uses a one-off Nginx
container without binding ports. After validation, the controller prepares log
ownership again and sends HUP to the existing master through Docker.
No new capability or writer restart is needed for a running proxy.

Nginx configuration is checked before reload. Handover preserves old SignalR
slot cookies for 30 seconds, then maps stale cookies to the current slot. Old
workers retain their 210-second shutdown budget; the controller first requests
closure of old-slot hubs after affinity grace, then waits up to 215 seconds and gives the application a subsequent
60-second application stop bound retirement. Existing upgraded sockets can
reconnect after their drain deadline. This is not durable message replay.

## Capacity and failure recovery

Deploy checks the owner of the HTTP, HTTPS and QUIC sockets on ports `80` and
`443` before pulling images or restarting services. A listener owned by a
process outside the production Compose Nginx fails preflight with its socket
and PID. Deploy leaves the serving proxy running for operator recovery.

After a reboot, check the Compose Nginx container and its logs if public HTTPS
is unavailable. Restore the Compose service with
`docker compose --profile full up -d --no-deps nginx` from `/opt/fooddiary`.
If a system `nginx.service` is already serving requests, validate the container
configuration and candidate readiness before a coordinated handover. Confirm
the container owns the public ports and the main and admin sites answer over
HTTPS before retrying Deploy.

Overlap requires at least 256 MiB available RAM and 768 MiB available RAM plus
free swap before each candidate startup. These are admission thresholds, not a
guarantee about peak memory. API startup is serialized against initializers; SSR
startup follows API readiness and any changed auxiliary prerequisite. Measure swap, request
latency and peak RSS on the first authorized deployment before tuning thresholds.

Private `.deploy-plan.json` records the in-flight phase and owned candidate
services. `.deploy-state.json` records the last completed slot/SHA/tag/contract fingerprint. A failed
pre-switch candidate stops only its owned slot. A no-migration switch failure
restores the old route, probes it and drains candidate connections before cleanup.
Failed rollback keeps both slots for inspection instead of destroying recovery
options. An interrupted retirement is idempotently completed only after the
candidate still passes exact-version proxy checks.

Before a migration attempt, failed backup recovery restarts only previously
running primary writers. After `migration-started`, automatic recovery never
restarts old images. Inspect the database and pinned images, complete a forward
recovery or restore the verified backup with matching images. See
[migration safety](BACKEND_MIGRATION_SAFETY.md).

There is one narrow forward recovery for the first installation: if its saved
plan reached `api-ready`, no completed state exists, and that exact API SHA/tag
still serves from the blue service, a later release may restart maintenance.
The candidate must have identical applied migration IDs, the same API contract
fingerprint, identical ports and unchanged blue routing. The new private plan
retains the complete failed plan in `recoveredFrom`. Normal verified backup and
target-readiness checks still run; pre-migration images are never restarted.
Other partial maintenance releases retain explicit recovery requirements.

The final client runtime installs the shared libraries needed by its copied
Node binary and executes `node --version` during image construction. A missing
linker dependency therefore fails image publication before SSR is replaced.

The next planner recovers an uncommitted migration-free handover first. For a
stopped controller, inspect the private plan, current container identities,
readiness and loopback probe under the same deploy lock. `abort` restores a safe
pre-migration/no-migration release; `finish` can resume a probed retirement.
After correcting an ingress configuration failure in `switching`, explicitly
retry `switch` under that lock, then repeat the workflow's public HTTPS and admin
SSO origin checks before `finish`. The retry rechecks the candidate's exact API
SHA/tag, SSR health and `/explore` warmup before changing the plan or route. It
retains saved workers for draining and never reruns migrations or restarts an
old image. An unhealthy candidate keeps the interrupted plan unchanged.
Never delete the plan or edit the active slot merely to bypass an inconsistency.
Command failures retain a private `.deploy-command-failure.log`; do not publish
its expanded environment or connection details.

## Verification

Run `python -B -m unittest discover -s scripts/deploy -p 'test_blue_green.py'` and
the existing deployment source/parallel/publication tests. Set
`FOODDIARY_NGINX_BINARY` to a local current Nginx binary for
`test_blue_green_nginx.py`. Linux CI runs the real fixture inside the pinned
production Nginx image and does not skip it. A local native Nginx pass is separate
from that Linux result; production rollout must wait for the complete CI gate.
