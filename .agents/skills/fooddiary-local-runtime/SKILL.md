---
name: fooddiary-local-runtime
description: Prepare or recover the local FoodDiary application for development or browser QA. Includes Food Diary Local, phone PWA and Cloudflare live preview requests such as "запусти на телефоне". Covers dependency readiness, frontend-to-API connectivity and process ownership.
---

# FoodDiary local runtime

Return a working local application whose checkout, API, dependencies, and browser connections are known.

## Shared desktop and phone development

For "запусти локально", "перейди к локальной разработке" and Food Diary Local,
build the client as specified in AGENTS.md and run
`npm --prefix FoodDiary.Web.Client run start:local` in a persistent session.
This single command starts or reuses the local API on 5300, one Angular server
on http://localhost:4200 and the paired Cloudflare preview through port 4216.
Do not launch a second frontend or API. Repeating the command reuses the managed
session and can reconnect a failed tunnel. `start:phone` is an alias.

The launcher retries a failed phone connection with delays of 5–60 seconds.
It checks the public manifest every 30 seconds once online. Three consecutive
Cloudflare 1033 responses replace the connector. A single failed probe leaves
it running. An unexpected exit of an already ready Angular process triggers
a frontend restart with the last requested phone mode.

For parallel desktop QA, reuse the current session. A request to inspect the
desktop layout does not request a phone shutdown. If the launcher itself must
be restarted, preserve the active phone mode and loopback address.

For "без телефона" use `npm --prefix FoodDiary.Web.Client run start:desktop`.
With an existing session this disconnects only the phone. Desktop and phone
use the same relative API paths and receive live updates from the same build.
Use the desktop URL printed by the launcher and verify a real app API request.
Angular listens on 127.0.0.1 and accepts both localhost and 127.0.0.1.
Readiness checks and the phone preview use the IPv4 address. If another checkout
occupies [::1]:4200 and IPv4 is free, preserve it and pass `-- --ipv4` to use
http://127.0.0.1:4200 for the desktop URL and the initial port check.
Keep the port fixed and never route a different checkout through the tunnel.

The named Cloudflare tunnel `fooddiary-local` must be free. This mode uses its own
ingress file under the user's `.cloudflared/fooddiary-phone` and serves only
`https://dev.fooddiary.club`. Never run the regular multi-host connector alongside it.
Verify the public manifest names Food Diary Local, unpaired JS and API calls return
403, and a paired browser can reach the app and the local API. WebMCP is disabled
on the public host. Avoid opening the pairing page during a user's scan.

On first use, open http://127.0.0.1:4217 on the PC. Ask the user to scan the
one-time QR in Chrome on Android, install Food Diary Local and sign in with
their local account. For an already installed app showing a pairing form,
refresh the PC page and enter the six digits below the QR directly in the app.
The QR and digits share one use and expire in ten minutes. Each refresh
replaces both. Keep codes and pairing links out of logs, screenshots and chat. The same
browser stays paired for 90 days across restarts. To reset all pairings, stop
the preview and remove only `devices.json` in the phone profile on explicit request.

Use `npm --prefix FoodDiary.Web.Client run stop:phone` to disconnect only the
phone, or `npm --prefix FoodDiary.Web.Client run stop:local` to stop the managed
session. A reused API stays running. Verify that the gateway and connector
have stopped before switching tunnel profiles. Report desktop and phone
availability separately if Cloudflare is unavailable.

## Isolated tasks

For an isolated task runtime, start with `scripts/Start-FoodDiaryTask.ps1` and
`docs/ai/AI_DEVELOPMENT.md`. It prepares owned data, ports, configuration and
frontend/API connectivity. Its disabled-provider statuses are explicit limitations,
not evidence that those journeys have passed. Use the normal root launch commands
when the user requests their usual local environment.

## Discover the current environment

Resolve the active checkout using Git, including whether it is a worktree. Read its root and relevant host/client/service AGENTS.md. Use `.llm-wiki/index.md` to navigate to runtime topology, then verify the relevant claims in current composition, configuration, and service documentation. Resolve all repository references against this checkout.

Inspect listening ports and existing application processes before starting replacements. Maintain a compact runtime record: checkout, frontend/admin/API URLs, process or session identifiers, which processes are reused versus created, and relevant isolated data-store identifiers. Avoid putting secrets or full sensitive process arguments in this record.

Determine which dependencies the requested journey requires from current configuration. A frontend and API alone may leave image uploads, email, background work, or cache-dependent behavior unavailable. Check actual dependencies rather than starting every possible service by default.

Use the root guide's standard frontend build, frontend start, and backend run commands. If concurrent work requires a different port or isolated database, document the reason and verify the frontend actually uses that API. Follow repository-level `.artifacts/` conventions for isolated .NET output. Bound concurrent builds according to available memory and other active work.

## Prove readiness

For Telegram work, inspect `docs/backend/TELEGRAM_TEST_STAND.md` and the existing
owned runtime before proposing a new bot, tunnel or stack. Revalidate bot
identity, API/bot environment flags and frontend origin; the runbook's historical
checkpoint is not current readiness. Stars additionally uses
`docs/backend/TELEGRAM_STARS.md` and the dedicated Telegram test environment.
An ordinary test-named bot does not by itself establish a test-backend account.

On Windows worktrees across drives, do not assume a junction to another
checkout's `node_modules` is compatible with Angular's asset resolution. A
reported build produced a combined C:/.../D:/... font path. If that reproduces,
use the worktree's own lockfile installation, preserving shared dependencies;
do not change production asset paths to compensate for the junction.

After interruption, discover existing owned runtimes with
`node scripts/ai/task-runtime.mjs list`. Reconcile each process PID and start
identity, checkout, lease and fixture ownership against live state before
relaunching or stopping it. A saved record or quiet log alone is insufficient.
Retain verified results whose source identity is still current; restore an
interrupted evidence publication through the existing Wiki recovery command.
Reconnect an owned browser tab only after confirming its account and context;
another tab's sign-in or unsaved draft does not transfer to it.

Check the requested frontend and API endpoints, then verify a real request from the rendered application reaches the intended backend. Do not substitute a successful health check for frontend-to-API connectivity. Confirm the checkout or revision serving the browser when multiple copies exist.

Use [fooddiary-browser-qa](../fooddiary-browser-qa/SKILL.md) when opening or checking
the rendered application. Chrome is the default; preserve an explicitly requested
browser and record the task's actual browser session in the runtime handoff.

When authentication is required, obtain local credentials through the location and rules in the current root guide. Use synthetic accounts appropriate to the authorized task. Never place secrets in generated launch helpers, command output, screenshots, or handoff records.

For the relevant flow, probe dependencies through useful application outcomes: an owned image round trip, a local inbox operation, or the applicable job behavior. Record each relevant integration as verified working locally, mocked, blocked, or untested, with its evidence or blocker. An internal billing overview does not prove that the payment provider works; opening a mail page does not prove delivery. Mark intercepted requests separately from real provider readiness.

Before starting a helper or service, record how to stop that owned process safely. Preserve reused processes and shared data. Leave the requested local application running when that is the user's intended result; stop only owned temporary helpers no longer needed.

## Return a usable handoff

Give clickable local application URLs, the serving checkout/revision, readiness evidence, and remaining environment blockers. Persist the safe runtime record for a long QA pass so another continuation can verify the existing environment before recreating it. Use the current repository commands and documentation as the source of launch details instead of copying a historical port map into this skill.
