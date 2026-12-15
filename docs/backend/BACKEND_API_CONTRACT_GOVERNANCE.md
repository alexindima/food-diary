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

## Idempotent Write Policy

The table lists every action using `EnableIdempotency`. The key column applies to the `Idempotency-Key` header. A receipt also permits recovery from the committed operation while an authenticated retry still sees a busy cache lease. Cache entries alone cannot guarantee that a provider effect will never be repeated.

`POST /api/v1/auth/refresh` uses session rotation. Do not rely on a cached response or reuse an old refresh token after an ambiguous result.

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
| POST | `/api/v1/meal-plans/{id:guid}/shopping-list` | optional | receipt |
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

For a POST, PUT or PATCH query precondition, use a non-nullable `expectedXxx`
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
