# Backend API Contract Governance

Date: 2026-03-28
Scope: HTTP contract of `FoodDiary.Presentation.Api` and `FoodDiary.Web.Api`

## Purpose

Protect the backend HTTP contract from accidental breaking changes.

## Current Contract Protection Layers

### 1. Presentation-Level Conventions

Repository tests already protect transport conventions in `Platform/tests/FoodDiary.Presentation.Api.Tests`.

Examples:

- controller conventions
- controller security contract
- request/response mappings
- error mapping behavior

### 2. Error Contract Snapshots

`Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.cs` verifies important error payloads against stored snapshots.

Snapshot file:

- `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/error-contract-snapshots.json`

### 3. Payload Contract Snapshots

`Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationPayloadContractIntegrationTests.cs` verifies normalized payload shapes for representative API responses.

Snapshot file:

- `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/payload-contract-snapshots.json`

### 4. OpenAPI Contract Snapshots

`Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.cs` verifies generated Swagger/OpenAPI output against stored snapshots.

Snapshot files:

- `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-focused-contract.json`
- `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-auth-admin-contract.json`
- `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-full-contract.json`

## Rules

- API routes, request bodies, response shapes, status codes, and documented error behavior are contract.
- If a backend change alters the HTTP contract, the relevant snapshot tests must fail before merge.
- Snapshot updates are allowed only when the contract change is intentional.
- Intentional contract changes should be called out explicitly in the PR/task closeout.

## Request preconditions and replacement

The endpoint snapshot includes request headers alongside path and query parameters.
Adding a required header or making an optional header required is a breaking change.
Header names compare case-insensitively. When comparing with a snapshot predating
header capture, check newly reported headers against the old controller and its
Swagger tests before deciding which clients need an update.

For a mutable current resource, capture the identity displayed before confirmation.
Pass it through the SDK, controller and command and compare it under the owner’s
write lock before changing anything. FD0027 checks expected parameters on
POST, PUT, PATCH and DELETE even when the binding annotation is missing.
HttpWritePolicyTests requires classification of every DELETE. A client, device
provider or product in the route may address a replaceable relationship.

- PUT `/api/v1/dietologist/permissions`, DELETE `/api/v1/dietologist/relationship`
  and the specialist's DELETE `/api/v1/dietologist/clients/{clientUserId}`
  require `expectedInvitationId`. The PUT body also requires `expectedPermissions`
  from the original read alongside the requested `permissions`. A missing precondition
  returns 400. A replacement or a stale permission set returns 409. Reload the
  relationship and let the user decide again.
- Ending a fasting session requires the displayed `expectedSessionId` and
  `expectedDurationRevision`, just like extending or shortening the duration.
- Weight and waist edits and deletes, wearable disconnects, USDA link changes and
  Web Push removals require `expectedRevision` in the query. Capture the opaque
  revision from the measurement, connection, product or subscription read.
  Web Push registration carries the observed revision in its body when replacing
  a registration. After a conflict, read again before confirming another change.
  FD0027 checks PUT and DELETE actions with the same explicit route template
  for a matching revision when either action declares a revision query parameter.
  A body revision is supported for upserts. The service checks the create case.
- For PATCH `/api/v1/goals` and PUT `/api/v1/users/desired-weight` or
  `/api/v1/users/desired-waist`, pass the observed goals `revision` as the
  `expectedRevision` query parameter. A missing precondition returns 400.
  A conflicting edit returns 409. Apply a combined change in one PATCH.
  Omitted weight and waist targets stay unchanged. Explicit null clears them.
  A PUT must include its value even when clearing it. Send the observed
  `goalsRevision` as `expectedGoalsRevision` in the profile body when
  specifying `hydrationGoal`. Profile hydration and `waterGoal` are one target.
- Meal and recipe PATCH requests require the editor's original `expectedRevision`
  in the query. The opaque value covers editable children and the recipe publication
  draft where applicable. Missing revisions return 400. A stale editor gets 409.
  Omit both meal collections to retain food, AI sessions and their nutrition.
  To replace food, send both `items` and `aiSessions`. An empty array explicitly
  clears that collection. Omitting a populated collection during replacement
  returns 400, as does omitting `isNutritionAutoCalculated` for an existing manual
  meal or a replacement with manual values. Include the contents to change totals
  or switch calculation mode. Omitted meal type, comment, image and satiety stay unchanged.
  Omit recipe steps to keep them. Sending an explicit collection replaces it.
  Keep the user's draft on conflict and require review before resubmission.
- Product PATCH expects the original `expectedRevision` in the request body
  when `imageAssetIds` is supplied, including an empty array. The same rule
  applies to a cover change or clear that replaces existing gallery rows.
  Missing or blank revisions return 400, stale revisions return 409. Preserve
  the draft for review on conflict. Scalar-only edits may omit the revision.
- USDA PUT and DELETE use the revision returned by the product save. Repeating
  the current link succeeds without changing the product. A different link is
  applied only after provider validation and a revision check on the owned row.
- Retain `measurementRevision` and the unit alongside the amount chosen from
  a product. Send `expectedProductRevision` and `expectedProductUnit` with each
  reference. A missing revision means the original basis (zero). A mismatch
  returns 409. Require a new amount before adopting a new basis. A returned
  `unknownNutrients` list distinguishes incomplete totals from measured zeros.
- When selecting a recipe for a meal or another recipe, keep its
  `servingRevision` with the quantity. Send it as `expectedRecipeRevision`.
  New references without a matching serving basis return 409
  (`Recipe.ServingConflict`). Preserve the draft and ask the user to check
  the current serving. A meal's saved nutrition snapshot may be reused
  for an edit of that meal. Never silently replace an old serving token
  with today's token. A recipe's editor revision is a separate precondition.
  The serving basis includes the total ingredient mass when all units are grams.
  Only convert grams with a matching serving version. Keep portions for historical
  rows without a matching mass. A pre-upgrade draft may require reselecting a recipe.
- Statistics use inclusive instant bounds. The summary derives missing body dates
  in the supplied reporting zone, defaulting to UTC. At most 366 calendar labels
  are accepted, counting both end dates. For a shifted 366-day window pass the
  reporting zone or explicit body dates. Composite summaries share a read snapshot.
- For GET `/api/v1/ai/usage/me`, distinguish confirmed usage, pending
  reservations and estimated charges. Display the server's remaining
  allowance. A missing provider count and a pending reservation past its expiry
  are estimates. A late confirmation replaces the estimate. Usage report totals
  use 64-bit token counts and share a read snapshot with their breakdowns.
- Supply the recorded date explicitly for meals, exercises, hydration and
  measurements. Missing and minimum dates are invalid. For product unit changes
  send an explicit portion and nutritional values for the new unit. Omitting a
  recipe translation confirmation during a partial edit preserves its state.
- POST `/api/v1/cycles` creates a profile. If a profile already exists it returns
  409 without changing settings or reapplying consent. Use the existing
  profile-specific settings and consent routes for intentional changes.

## Idempotent Write Policy

The table lists every action using `EnableIdempotency`. The key column applies to the `Idempotency-Key` header. A receipt also permits recovery from the committed operation while an authenticated retry still sees a busy cache lease. Cache entries alone cannot guarantee that a provider effect will never be repeated.

`POST /api/v1/auth/refresh` uses session rotation. Do not rely on a cached response or reuse an old refresh token after an ambiguous result.

`POST /api/v1/meals/repeat-day` checks the selected source revisions and the
target day's meal list and revisions before copying. To recover a lost response,
retry with the same `Idempotency-Key` and unchanged request. Replay returns the
original receipt without extending its 30-second undo window.

`POST /api/v1/meals/{id:guid}/repeat-selection` checks the source revision
and the destination day for duplicates under the same lock. Omit `items` to
scale the whole meal by `servings`, including manual nutrition. For calculated
meals, send selected item IDs with final amounts and `servings: 1`. An explicit
duplicate confirmation is a new request with its own key. Successful copies
use the same receipt, retry and undo rules as a day.

For `POST /api/v1/meals/repeat-day/undo`, send the receipt's `undoToken` in the
request body before `undoUntilUtc`. The server checks the owner, expiry and
every copy's revision under lock. If any copy is missing, edited or saved to
favorites, the entire undo fails with HTTP 409. A second undo after success
also returns 409. This action does not replay the previous response.

`POST /api/v1/auth/email-code/request` reserves one active code per mailbox in the
same transaction as the outbound email. A repeat during cooldown returns 204
without sending a second email. A later send replaces the proof.
`POST /api/v1/auth/email-code/login` consumes that proof once when it creates a
session. Recovery and account linking pass `existingAccountOnly: true` on
both calls. An unknown mailbox then receives no email and the request still
returns 204. The exchange cannot create a diary, including with a code from
an earlier registration attempt. Omitting the flag keeps the usual browser
sign-in or registration flow. Telegram Mini App email codes require the
existing-account flow and issue a Telegram session. Linking still requires
separate confirmation. Both operations are anonymous and must stay outside response
replay. After an ambiguous login, check the current session before requesting
another code.

Authentication mail uses four independent per-recipient limits. Login codes,
password resets, email verification (including the initial registration or
Facebook verification), and Telegram backup email each allow one request per
60 seconds and five per rolling hour. Both Telegram flows share the backup
email limit. A denied request leaves the last link or code usable until its
original expiry. Public code and reset requests keep their neutral responses.
The admission check runs before enqueue. A failed enqueue can consume a slot.
Redis shares the limits between API instances. A single-instance host without
Redis tracks the rolling hour in memory. Login codes also retain their existing
transactional database checks. These limits govern requests for new messages,
independently of transport retries and delivery delays.

`POST /api/v1/export/cycle/sensitive/code` issues one export challenge per
authenticated passwordless owner. The server resolves the verified email or
Telegram destination. Both channels share a 60-second cooldown and a rolling
limit of five sends per hour. A replacement invalidates the previous proof.
`POST /api/v1/export/cycle/sensitive` accepts the current password or consumes
the matching six-digit proof once, with a five-minute lifetime and five attempts.
The proof is scoped to the owner, cycle, date range, offset, channel, destination
and account security version. Neither POST permits impersonation or response
replay. If a download is interrupted after redemption, request a fresh code.

Three routes need additional checks when a response is replayed.

- Checkout stores its replay deadline alongside the cached response. A Telegram
  Stars invoice expires 15 minutes after its original creation, including
  when the same invoice is resumed. An expired checkout or legacy cache entry
  missing the deadline returns HTTP 409 with `Idempotency.ResponseExpired`.
  Keep the key reserved for its full retention period. Other providers retain
  the normal response lifetime.

- A bulk recommendation has a required body key even without the optional HTTP
  header. The first successful dispatch binds the trimmed text to that key for
  the dietologist. A partial batch can resume with the same content. Changed
  text returns HTTP 409 with `Dietologist.BulkContentConflict` before any
  recipients are written. The header, when supplied, also binds the entire HTTP
  request, including the recipient list.
- A cached upload URL is usable only before `expiresAtUtc`. At or after that
  instant the reserved key returns HTTP 409 with `Idempotency.ResponseExpired`.
  Start a new upload with a new key. A retry during the reservation cannot
  create a second asset. Never extend a signed URL by changing its reported date.

<!-- BEGIN HTTP REPLAY -->
| Method | Route | Key | Replay |
| --- | --- | --- | --- |
| POST | `/api/v1/admin/achievement-definitions` | optional | cache |
| POST | `/api/v1/admin/ai-prompts/test` | required | cache |
| POST | `/api/v1/admin/catalog/products/import` | required | cache |
| POST | `/api/v1/admin/catalog/recipes/import` | required | cache |
| POST | `/api/v1/admin/daily-advices/groups/import` | required | cache |
| POST | `/api/v1/admin/daily-advices/import` | required | cache |
| POST | `/api/v1/admin/email-templates/test` | optional | cache |
| POST | `/api/v1/admin/lessons/import` | required | cache |
| POST | `/api/v1/admin/lessons` | optional | receipt |
| POST | `/api/v1/admin/meal-plans` | optional | receipt |
| POST | `/api/v1/admin/users/{id:guid}/notifications/test` | optional | cache |
| POST | `/api/v1/ai/food/nutrition` | required | cache |
| POST | `/api/v1/ai/food/recipe-import/video` | required | cache |
| POST | `/api/v1/ai/food/recipe-import` | required | cache |
| POST | `/api/v1/ai/food/text` | required | cache |
| POST | `/api/v1/ai/food/vision` | required | cache |
| POST | `/api/v1/billing/cancel` | optional | cache |
| POST | `/api/v1/billing/cancellations/{cancellationId:guid}/feedback` | optional | cache |
| POST | `/api/v1/billing/checkout-session` | required | cache |
| POST | `/api/v1/billing/portal-session` | optional | cache |
| POST | `/api/v1/billing/trial` | optional | cache |
| POST | `/api/v1/dashboard/test-email` | optional | cache |
| POST | `/api/v1/dietologist/clients/{clientUserId:guid}/recommendations` | optional | receipt |
| POST | `/api/v1/dietologist/clients/{clientUserId:guid}/tasks` | optional | receipt |
| POST | `/api/v1/dietologist/invite` | optional | cache |
| POST | `/api/v1/dietologist/recommendation-templates` | optional | receipt |
| POST | `/api/v1/dietologist/recommendations/bulk` | optional | cache |
| POST | `/api/v1/exercises` | optional | receipt |
| POST | `/api/v1/fasting/start` | required | receipt |
| POST | `/api/v1/hydrations` | required | receipt |
| POST | `/api/v1/images/upload-url` | optional | cache |
| POST | `/api/v1/images/{assetId:guid}/confirm` | optional | cache |
| POST | `/api/v1/marketing/attribution-events/signup` | required | cache |
| POST | `/api/v1/marketing/attribution-events` | required | cache |
| POST | `/api/v1/meal-plans/{id:guid}/adopt` | optional | receipt |
| POST | `/api/v1/meal-plans/{id:guid}/meals` | optional | receipt |
| POST | `/api/v1/meal-plans/{id:guid}/shopping-list` | optional | receipt |
| POST | `/api/v1/meal-plans` | optional | receipt |
| POST | `/api/v1/meals/planned/products` | optional | cache |
| POST | `/api/v1/meals/planned` | optional | cache |
| POST | `/api/v1/meals/repeat-day` | optional | receipt |
| POST | `/api/v1/meals/{id:guid}/repeat-selection` | optional | receipt |
| POST | `/api/v1/meals/{id:guid}/repeat` | optional | receipt |
| POST | `/api/v1/meals` | optional | receipt |
| POST | `/api/v1/notifications/test/schedule` | optional | cache |
| POST | `/api/v1/products/{id:guid}/duplicate` | optional | receipt |
| POST | `/api/v1/products` | optional | receipt |
| POST | `/api/v1/recipes/{id:guid}/duplicate` | optional | receipt |
| POST | `/api/v1/recipes/{recipeId:guid}/comments` | optional | receipt |
| POST | `/api/v1/recipes/{recipeId:guid}/likes/toggle` | required | cache |
| POST | `/api/v1/recipes` | optional | receipt |
| POST | `/api/v1/recommendations/{recommendationId:guid}/comments` | optional | receipt |
| POST | `/api/v1/reports` | optional | cache |
| POST | `/api/v1/shopping-lists/{id:guid}/append` | required | receipt |
| POST | `/api/v1/shopping-lists` | optional | receipt |
| POST | `/api/v1/waist-entries` | required | cache |
| POST | `/api/v1/wearables/{provider}/connect` | required | cache |
| POST | `/api/v1/wearables/{provider}/sync` | required | cache |
| POST | `/api/v1/weight-entries` | optional | cache |
<!-- END HTTP REPLAY -->

The matched route determines the path for both the cache key and the request hash. Literal casing, the trailing slash, equivalent numeric API versions and GUID spellings share one identity. Opaque parameters retain their casing. A changed payload or query with the same scoped key conflicts.

During rollout keep clients on the published canonical URLs and avoid mixed server versions for keyed traffic. Existing canonical hashes are unchanged. Older keys issued only on alternative URL spellings cannot be reconstructed from their hashes. Drain such retries through the configured retention window before switching versions.

For protected requests with a key, the following rules apply.

- return the cached successful response for the same user, canonical path, key and request hash
- replay must preserve the original status code, JSON body, and `Location` header for created or accepted resources; adding another replayed header requires an explicit allow-list review
- only completed `2xx` responses are finalized and cached; validation failures, server/provider failures, action exceptions, and unsupported result shapes release the current reservation so a legitimate retry can run immediately
- releasing or completing a reservation must atomically match its request hash and owner token, so a stale request cannot modify a newer reservation
- authenticated requests are scoped by the normalized application user identifier (including supported `nameidentifier`/`sub` claims) and fail closed when that identifier is unavailable; unauthenticated requests retain the explicit anonymous scope
- idempotency is now opt-in at the presentation layer through `EnableIdempotencyAttribute`; it is no longer a blanket policy for every POST action
- changes to global idempotency behavior should be reviewed like other contract changes, not treated as an invisible infrastructure detail

## Request Payload Limits

The host-wide request body limit is only a final safety net. Endpoints that accept expensive, nested, bulk, or provider-bound JSON payloads must also declare a narrower presentation-layer limit with all three contract elements:

- `RequestSizeLimitAttribute` for the server-side body reader
- `RejectOversizedRequestAttribute` for an early `Content-Length` rejection with the standard API error body
- `ProducesApiErrorResponse(413)` so OpenAPI clients see the intentional contract

Shared limits belong in `PresentationRequestLimits`; endpoint-specific limits may remain beside the endpoint when they are part of a dedicated processor contract. Raising a limit requires checking validator bounds, memory/CPU amplification, provider limits, and the OpenAPI snapshot change.

Generated OpenAPI security is operation-scoped: actions classified with
`[Authorize]` declare the Bearer requirement, while actions explicitly marked
`[AllowAnonymous]` declare an empty security requirement. New controller actions
must classify their access explicitly so the runtime and generated contract stay
aligned.

## When To Update Snapshots

Update snapshots only when the change is intended and reviewed.

Examples:

- new route added
- request or response field added or removed
- status code behavior changed
- auth/admin route contract changed
- error payload shape changed

Do not update snapshots just to make tests green.

## How To Update Snapshots

Use the existing integration tests with the environment variable:

```powershell
$env:UPDATE_CONTRACT_SNAPSHOTS='1'
dotnet test Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FoodDiary.Web.Api.IntegrationTests.csproj --no-restore /p:UseSharedCompilation=false
Remove-Item Env:UPDATE_CONTRACT_SNAPSHOTS
```

For a narrower update, run a filtered test command instead of the full project.

Example for Swagger/OpenAPI only:

```powershell
$env:UPDATE_CONTRACT_SNAPSHOTS='1'
dotnet test Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FoodDiary.Web.Api.IntegrationTests.csproj --filter "SwaggerJson_" -c Release
Remove-Item Env:UPDATE_CONTRACT_SNAPSHOTS
```

Notes:

- Snapshot files live in the repository and must be committed when intentionally changed.
- CI reads those checked-in files from `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/`; if a Swagger snapshot fails in CI, the usual cause is stale committed contract snapshots, not a missing file in the build environment.

## Review Expectations

When snapshots change, review:

- route names
- request body presence
- response status codes
- auth-protected vs anonymous endpoints
- new required fields
- removed fields
- error payload semantics

## Minimum Requirement For Backend PRs

If a change affects backend HTTP contract, at least one of these must happen:

1. existing contract snapshots stay green without modification
2. relevant snapshots are intentionally updated and reviewed
3. a new contract snapshot/test is added for the new API surface

Repository process support:

- the repository PR template now includes an `API Contract Review` section so intentional contract changes are called out during review instead of being hidden only inside snapshot diffs

## Concurrent changes and retries

Classify every PUT and PATCH action in `HttpWritePolicyTests` as a resource
edit, a workflow transition or a conditional transition. For a relative change
or a move to another phase, send the identity and, where necessary, the revision
observed by the caller. Check the precondition again at persistence time. Cover
a retry after a lost response and competing writes in behavior tests. The HTTP
verb alone cannot guarantee safe retries.

For a POST, PUT, PATCH or DELETE query precondition, use a non-nullable `expectedXxx`
parameter with `[FromQuery, BindRequired]` and pass it to the command.
FD0027 checks this convention. The architecture test also inventories actions,
so dropping the parameter altogether cannot silently bypass the convention.
For each relative operation, send the same HTTP request twice and check the
persisted result. Include an intervening state change and two independent
writers when the operation can race.

Classify a POST that changes an observed agreement or session as a
conditional transition. For billing cancellation send the overview's
`agreementVersion` as `expectedAgreementVersion`. Reject a mismatch before
calling the provider. A first click from a stale tab needs this check even
when an idempotency key is available.

Fasting start requires an `Idempotency-Key` per intentional start. Preserve
it on retry, even when the previous session has ended. The durable receipt
identifies the original operation. Read the current session to determine
what is active now.

The six fasting mutations on an existing session require `expectedSessionId`.
Extending and reducing also require `expectedDurationRevision` from
`durationRevision`. A check-in appends one row to the session history and
requires `expectedCheckInCount` from the observed `checkIns.length`. Zero
is valid for either precondition. This count identifies a position only while
the history is append-only. Before adding removal or pagination, introduce a
persistent revision independent of the returned rows. Successful check-in and
duration responses include every check-in in the session.

A missing precondition returns 400. A stale revision, check-in position or
different active session returns 409. Re-read the current session before
making a new decision. Do not automatically repeat an operation against the
refreshed state. Apply the duration revision migration before enabling these
writes, coordinate the API and web release, and reload open clients.

When a client task changes between read and save, the API checks the observed
status and its last transition timestamp. This covers a return to the original
status, even with a frozen clock. On conflict the API returns 409 and rolls
back the notification. Fetch the task again before choosing the next action.

## Notes

- The repo already had the technical mechanism; this document formalizes how to use it.
- Contract governance complements, not replaces, behavior tests and critical PostgreSQL-backed flow tests.
