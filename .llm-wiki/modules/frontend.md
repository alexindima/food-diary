---
id: module.frontend
kind: module
status: current
sources:
  - FoodDiary.Web.Client/AGENTS.md
  - FoodDiary.Web.Client/eslint/AGENTS.md
  - FoodDiary.Web.Client/src/app/AGENTS.md
  - FoodDiary.Web.Client/src/app/features/AGENTS.md
  - FoodDiary.Web.Client/projects/fooddiary-admin/AGENTS.md
  - FoodDiary.Web.Client/projects/fd-ui-kit/AGENTS.md
  - FoodDiary.Web.Client/projects/fd-tour/AGENTS.md
  - FoodDiary.Web.Client/projects/fd-webmcp/AGENTS.md
  - docs/frontend/FRONTEND_ARCHITECTURE.md
  - docs/frontend/API_SDK.md
  - FoodDiary.Web.Client/api-sdk/user.openapi.json
  - FoodDiary.Web.Client/api-sdk/admin.openapi.json
  - FoodDiary.Web.Client/projects/fooddiary-admin/src/app/features/admin-meal-plans/pages/admin-meal-plan-editor.ts
  - FoodDiary.Telegram.Bot/Api/bot.openapi.json
  - docs/backend/BROWSER_SESSIONS.md
  - docs/adr/0058-browser-sessions-in-the-existing-api.md
  - docs/frontend/SCRIPT_CSP.md
  - docs/frontend/WEB_QUALITY.md
  - docs/adr/0055-atomic-frontend-publication-and-asset-retention.md
  - docs/adr/0056-shopping-list-content-revisions.md
  - docs/adr/0061-frontend-release-retention.md
  - docs/frontend/PUBLIC_RECIPES.md
  - FoodDiary.Web.Client/src/app/shared/api/sdk/products-sdk.ts
  - FoodDiary.Web.Client/src/app/features/products/api/product.service.ts
---

# Frontend

The frontend workspace contains the main Angular application, an admin
application, the `fd-ui-kit` component library, the `fd-tour` engine and the
`fd-webmcp` local browser-tool infrastructure. WebMCP applications own their
scenarios, authentication, routes and API redaction; the library shares only
browser registration/execution and screen contracts/guards.

## Boundaries

- Application features live under `src/app/features/<feature>/`.
- Feature roots are not public import surfaces; import concrete layers.
- Shared models cannot depend on API, UI, or feature-local code.
- Shared API code cannot depend on UI or feature-local code.
- Reusable UI primitives come from `fd-ui-kit`.
- Route files are composition boundaries and must not be imported by feature
  implementation code.

The complete dependency model is in
[`FRONTEND_ARCHITECTURE.md`](../../docs/frontend/FRONTEND_ARCHITECTURE.md).

## Implementation Defaults

The admin AI prompt editor keeps the revision returned by the admin SDK
with the selected template. After a save conflict it preserves the draft,
blocks another save and requires an explicit reload and review.

The admin meal-plan editor sends the loaded plan's `revision` as
`expectedRevision` on replacement. A conflict leaves the draft in the form.
Creation omits the revision. Check the generated admin client alongside the
[contract review](../workflows/api-compatibility.md).

New application code uses strict TypeScript, signals, `OnPush`, native template
control flow, lazy feature routes, and SSR-safe browser access. New UI copy must
be updated in both English and Russian locale files.

For a component, look for one class and its adjacent template with the same
basename. For a service or facade, derive the filename from the class name,
for example `meal-list.facade.ts` for `MealListFacade`. Look for `inject()`
dependencies at the start of the class. In API services, keep SDK construction
after both the HTTP client and the base URL. Check the explicit provider of
a stateful feature facade when editing its lifecycle. Run
`npm run lint` and `npm run check:state-ownership` from the client workspace.

For a template binding, follow the adjacent component's signals and computed
values to the owning state. The local ESLint rule `no-template-method-call`
checks Angular's resolved class methods outside events and `@for` tracking.
Signal reads are valid calls. Use `node scripts/verify-template-lint.mjs` in
the client workspace to check this distinction after compiler upgrades.
For local calendar dates, follow the shared `CurrentLocalDayService` in the
UI kit. Check translated option labels after a language change in the same view.
Application and test TypeScript builds enable `noUncheckedIndexedAccess`. Verify how a
missing entry is handled at the input boundary. For editable rows, trace the
field or ID used for tracking. Every Angular template has the same cyclomatic
complexity limit of five. Keep translated signal values reactive when the user
changes languages. The focused lint rule tests run through
`npm run test:tooling`.

Before editing, read the root frontend guide and the nearest applicable scoped
guide. UI kit, admin, tour, WebMCP, application root, and feature folders have
additional local rules. For linting, follow the [ESLint guide](../../FoodDiary.Web.Client/eslint/AGENTS.md).
The root `eslint.config.js` orders the workspace checks. Look in `eslint/configs`
for settings, `eslint/architecture` for import boundaries, `eslint/rules` for
individual checks and `eslint/tests` for their regression tests.

## Web guidance policy

`Tooling/WebQuality` binds the complete pinned Google catalogue to applicability
decisions, source assertions, owner contracts, browser journeys and performance
budgets. The main CI workflow invokes its reusable workflow automatically.
See [WEB_QUALITY.md](../../docs/frontend/WEB_QUALITY.md) for execution, update
review and the explicit manual/field assessments. A passing automated scope
does not certify every guide or every application screen.

## API SDK

The web and admin clients use `fd-api/replayable-create` for creation endpoints
with durable receipts. Construct the payload once and keep its key across
resubscriptions. Only a new user action should receive a new key. See
[replay after an uncertain response](../../docs/architecture/ai-development-reliability.md#replay-after-an-uncertain-response).

For current HTTP operations, inspect the method entries under `paths` in the
[user](../../FoodDiary.Web.Client/api-sdk/user.openapi.json),
[admin](../../FoodDiary.Web.Client/api-sdk/admin.openapi.json) or
[bot](../../FoodDiary.Telegram.Bot/Api/bot.openapi.json) OpenAPI export.
Confirm each affected client and its adapters before changing a shared route.

The user API has an OpenAPI-generated Angular SDK under `src/app/shared/api/sdk/`.
The services using these clients include meals/recipes, dashboard/statistics,
cycles, the dietologist workspace, user profiles, notifications, auth/session,
AI, image coordination, exports, telemetry and marketing. Feature
adapters preserve UI models, date/quantity contracts and error behavior while
the SDK uses the existing HttpClient pipeline, per-call headers and contexts.
Cross-feature capability implementations load on demand at the composition root
and preserve request identity across retries. Swagger retains C# nullable reference
metadata in the isolated client schema; direct storage uploads and SignalR stay in their owning adapters.

The admin app has a separate generated client under
`projects/fooddiary-admin/src/app/shared/api/sdk/`. Admin adapters and the user
app share generator tooling and schema selection. Imports and session ownership stay
separate. Admin paging, dynamic filters, SSO cookie policy and import idempotency
remain in the existing services. List meal plans use the actual summary model;
the editor fetches full detail separately.

Ordinary user and admin authentication use separate opaque HttpOnly cookies in
the existing API. JavaScript holds only identity, roles and public session/context
selectors; reload calls `POST /auth/session`. Admin entry tries its own session,
then diary SSO, then password or linked Google confirmation on the admin origin.
Impersonation selects an independent cookie per tab context. Explicit Telegram
Mini App mode retains a bearer only in
memory. See [browser sessions](../../docs/backend/BROWSER_SESSIONS.md) and ADR 0058
for CSRF, device isolation, admin expiry and coordinated release requirements.

The user website and installed PWA share passkeys for existing accounts.
The security section in the profile enrolls or revokes a key after recent
sign-in. The login form offers explicit WebAuthn and conditional autofill on
supported browsers. A verified assertion creates the ordinary browser session.
Reopening a signed-in PWA does not require another assertion.

Foreground activity in the main browser/PWA client can revalidate an ordinary
session at most hourly. Eligible sessions renew through `POST /auth/session`
within the server policy's renewal window. Ordinary sessions have no absolute
maximum by default; an explicit server policy can optionally impose one. These cookie writes
share the sign-in/logout queue and origin Web Lock; admin and impersonation do
not gain this automatic renewal. The wire response fields remain unchanged.

Transient session restoration has visible retry in both apps. Pending logout
persists public selectors across reload and cannot revoke a replacement account;
the main app and admin reject stale responses for a newer selection. Production
main-site builds add trusted per-document script hashes and SSR responses use a
fresh nonce. Keep their finalized PWA manifest and private SSR hash manifest in
the same artifact; see [script CSP](../../docs/frontend/SCRIPT_CSP.md).

The Telegram bot has its own generated C# client for FoodDiary API operations
under `FoodDiary.Telegram.Bot/Api/Generated/`. Existing adapters retain credentials,
bounded responses, lease/security-version checks, UTC/calendar contracts and
decimal nutrition totals. The isolated SDK export includes hidden web
telemetry/attribution routes while published Swagger remains unchanged.

`npm run check:api-client-usage` protects both Angular apps from handwritten HTTP
requests and runs through lint and CI. TypeScript source guards retain
only reviewed method/verb/target exceptions for generated transport forwarding,
interceptors, signed uploads and static translations. The architecture suite's
`GeneratedApiClientUsageTests` applies the corresponding policy to the bot.

Read the concrete generated method and adapter needed for the task. Regenerate
with `npm run sdk:update` after API changes, and use `npm run sdk:check:api` to
check the live contract and generated output. Use the corresponding
`sdk:admin:update` and `sdk:admin:check:api` commands for admin, or
`sdk:bot:update` and `sdk:bot:check:api` for the bot. See
[`API_SDK.md`](../../docs/frontend/API_SDK.md) for scope, prerequisites, CI
checks and the separate requirement for mobile API compatibility.

Shopping-list detail responses carry an opaque `revision`; every PATCH requires
the editable snapshot's `expectedRevision`. Invalid or missing values return 400,
and stale values return 409 with `ShoppingList.RevisionConflict`. Clients preserve
the draft and require explicit reload or reconciliation after conflict.
[ADR 0056](../../docs/adr/0056-shopping-list-content-revisions.md) requires older
packaged clients to update before editing; other endpoint compatibility rules
remain unchanged. Release the matching API and web bundle together.

Both Angular sites publish complete immutable releases inside stable Nginx bind
roots, then atomically switch the internal `current` pointer. Only content-hashed
JS/CSS/media may fall back to retained assets. HTML, workers and service-worker
manifests come from the selected release and never use that fallback. Publish
static assets before the matching SSR image.
[ADR 0055](../../docs/adr/0055-atomic-frontend-publication-and-asset-retention.md)
and the [public-recipes runbook](../../docs/frontend/PUBLIC_RECIPES.md) define
migration and coordinated rollback.
[ADR 0061](../../docs/adr/0061-frontend-release-retention.md) prunes full release
directories older than seven days after successful deployment. The `current`
and `previous` targets remain available regardless of age. Retained asset expiry
requires a separate browser and service-worker policy.
