# ADR 0060: Single-host blue-green API and SSR deployment

- Status: Accepted
- Date: 2026-11-02
- Owners: Deployment and API hosts
- Related: [0055](0055-atomic-frontend-publication-and-asset-retention.md), [0058](0058-browser-sessions-in-the-existing-api.md)
- Supersedes: None

## Context

Production is one small Docker Compose host. The previous deployment stopped all
primary writers before every backup, then recreated API, SSR and ingress. Static
frontend publication already uses immutable releases and retained hashed assets.
Redis and a shared DataProtection keyring exist; SignalR now uses Redis backplane.
The host can temporarily accommodate a second API/SSR using its swap reserve.

## Decision

Use two API/SSR slots. Existing `api`/`client-ssr` are blue; `api-green` and
`client-ssr-green` are green. Each SSR calls its own API. Ingress routes to one
active slot using a generated configuration in its existing directory mount.
Regular switching tests configuration and reloads the running Nginx master.

The candidate Initializer's read-only migration inventory must agree with the
live database history. Unknown/ahead histories block deployment. For managed
releases with identical migration sets and unchanged or verified backward-compatible API contracts, keep the active slot serving while the
candidate warms, verify its exact SHA/tag and readiness, prepare static assets,
warm matching SSR, then switch and probe the actual proxy. State is committed
only after successful checks and bounded retirement. Activate staged static HTML
after this verified primary completion. Candidate failure before
switch leaves the active slot alone; a failed switch restores its routing.

An uninitialized deployment takes the maintenance path once, establishing the
backplane, Nginx draining/affinity and managed slot state together. Pending
migrations and explicit maintenance releases stop both API slots and primary
workers before verified backup and migration. Never restart old images after a
migration attempt automatically. Online expand/contract migration is outside this
decision. Routine releases still take an online, verified backup.

An interrupted first installation can roll forward after `api-ready` when no
completed state exists. Require the exact failed-plan API SHA/tag on the blue
service, unchanged routing/ports, identical migration inventory and the same API
contract. Preserve the failed plan in `recoveredFrom` and re-enter the ordinary
maintenance backup/start sequence. This never restarts pre-migration images;
other post-migration failures still require explicit recovery.

SignalR negotiation returns an HttpOnly, Secure, SameSite=None routing cookie for
both ordinary browsers and the embedded Telegram client. It grants no authentication. During
handover that cookie routes transport requests to their original process. After
a 30-second negotiation grace, stale cookies route to the active slot. Nginx
workers drain for up to 210 seconds; the controller waits up to 215 seconds and
then gives the retired application a 60-second stop deadline. Persistent sockets
may reconnect; Redis routes user events while both APIs run, without promising
replay. HTTP request budgets, including 190-second video imports, fit the drain.

Keep workers single, serialize initializers, and keep initializer work out of
candidate API startup. Check available RAM plus swap before overlap and before
each candidate service starts. A failed headroom check preserves active traffic.
This guard is not a peak-memory guarantee; measure the first production rollout.

## Alternatives and consequences

Kubernetes or a new permanent proxy adds operational cost on this host. Ordinary
container replacement retains the downtime. Two slots reuse existing services,
security restrictions, Redis and keys, at the cost of temporary memory and a
longer deployment while connections drain.

All images continue to be built, signed and verified by digest for the same
authorized source revision. Component build skipping is a separate change.
The API integration snapshot directory's Git tree identity is retained per
release. The initial implementation used maintenance for any changed fingerprint;
the shorter-critical-path amendment below permits verified compatible changes.
Matching snapshots protect the frontend
publication/rollback window; snapshot equality cannot certify database, cache,
queue or behavior compatibility. HTTP compatibility remains a release requirement, including old
tabs/PWAs; maintenance alone cannot repair a breaking client contract.

## Enforcement

### Amendment: controlled maintenance and reviewed overlap (2026-12-10)

Maintenance explicitly serves a non-cacheable HTTP 503 with Retry-After through
the existing ingress before stopping primary writers. Previous workers drain
first; verified candidate readiness removes maintenance. Record the reason and
maintenance interval in the private plan and Actions output. Pre-migration
recovery restores old routing only after old writers are ready; post-migration
failure retains controlled maintenance for forward recovery.

The conservative migration/contract gates have one explicit exception: a
source-controlled compatibility review for an exact previous deployed SHA,
candidate contract tree and complete pending migration set. CI attests both
migration source files against the authorized candidate revision; the host
matches the candidate SHA and live history before using it. Reviews must cover
mixed frontend/API/worker versions, rollback and partial migration failure.
The approval list starts empty. Pending migrations are never classified as
online-safe by naming or SQL heuristics. Other bootstrap, ingress, image,
history and capacity safeguards remain mandatory.

### Amendment: shorter primary critical path (2026-12-10)

For migration-free overlap, the authorized source may attest the canonical API
comparison against the exact deployed SHA and snapshot tree. Zero breaking changes
and zero behavioral restrictions permit a backward-compatible transition; stale
or incomplete baseline evidence cannot authorize it. Unknown SQL safety still
requires the exact reviewed migration exception above. Changed auxiliary
implementations also retain maintenance unless their exact transition is reviewed.

Prepare immutable frontend assets before maintenance starts, retaining them for both
worker generations. Keep current HTML and service-worker manifests unchanged
until the API/SSR handover is verified and primary state is committed. A later
activation or deferred auxiliary failure fails the workflow but preserves that
verified primary and its backward-compatible old frontend.

Source-identical auxiliary implementations and background-worker recreation can
finish after primary completion. Changed auxiliary build inputs keep their
prerequisite barrier, and auxiliary startup remains serialized on this host.
An empty verified migration inventory skips the no-op initializer update.

Host-local, exact-source real-time control requests a reconnect-permitted hub
close before waiting for old Nginx workers. It resumes admission on safe recovery.
This does not shorten the 210-second ordinary-request budget or abort ordinary
HTTP. Old API versions retain legacy bounded draining. Browser clients continue
capped reconnect attempts through longer maintenance; intentional logout and
security-driven terminal closure keep their existing semantics.

`scripts/deploy/test_blue_green.py` covers decisions, failures, state and recovery.
`test_blue_green_nginx.py` exercises the production public locations with real
Nginx, including an in-flight HTTP request, upgraded WebSocket, affinity, stale
cookies and SSR. Linux CI runs that fixture in the pinned production Nginx image.
The existing shell barrier, signed-receipt, metadata-denial and PWA fixtures stay
mandatory. See the [operational runbook](../backend/BLUE_GREEN_DEPLOYMENT.md).
