---
id: workflow-api-compatibility
kind: workflow
status: current
title: Review API compatibility
summary: Classify OpenAPI snapshot changes as additive or potentially breaking before handoff.
tags:
  - workflow
  - api
  - compatibility
sources:
  - .github/workflows/ci-tests.yml
  - Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots/openapi-full-contract.json
  - Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.cs
  - Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.OpenApi.cs
  - Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.OpenApiSnapshots.cs
  - Hosts/tests/FoodDiary.Web.Api.IntegrationTests/OpenApiSdkExportTests.cs
  - .llm-wiki/tools/Test-LlmWikiApiCompatibility.ps1
  - .llm-wiki/tools/Test-LlmWikiApiCompatibilityRegression.ps1
  - .llm-wiki/tools/LlmWikiGitPaths.ps1
  - .llm-wiki/tools/LlmWikiApiAcceptance.ps1
  - .llm-wiki/policies/api-compatibility-acceptance.json
  - docs/adr/0056-shopping-list-content-revisions.md
  - docs/adr/0058-browser-sessions-in-the-existing-api.md
  - docs/frontend/API_SDK.md
  - docs/backend/BACKEND_API_CONTRACT_GOVERNANCE.md
  - Modules/MealPlanning/Presentation/MealPlans/Requests/SaveCatalogMealPlanHttpRequest.cs
  - Modules/MealPlanning/Application/MealPlans/Commands/SaveCatalogMealPlan/SaveCatalogMealPlanCommandValidator.cs
---

# Review API compatibility

The endpoint snapshot records request headers in `HeaderParameters`. The
compatibility check reports newly required headers and optional headers that
became required. Compare header names case-insensitively. For a baseline that
predates header capture, check each reported addition against the previous
controller and Swagger tests. See the [HTTP contract guide](../../docs/backend/BACKEND_API_CONTRACT_GOVERNANCE.md)
for required idempotency keys and preconditions on relationship writes.

For admin AI prompt edits, verify both OpenAPI views and the generated admin
client. Existing templates require their current revision. Omitting it is
valid for creation. Check that an outdated editor receives a conflict even
when only the activation flag has changed.

Catalog meal plans use the same request model for creation and replacement.
Check both operations even when the OpenAPI field is optional. The editor
sends the original `expectedRevision` on PUT. Missing values return 400 and
stale values return 409. Verify that a stale edit cannot restore a day removed
by a different editor.

JSON property lookups use direct named-property access instead of enumerating
every property through a pipeline. Compatibility rules and missing-property
handling remain unchanged.

After regenerating API contract snapshots, compare them with the intended base:

```powershell
./.llm-wiki/wiki.ps1 api-compat -BaseRef origin/master -FailOnBreaking
```

For pushes, CI compares API contracts with the latest successful CI push on the
same branch that is an ancestor of the pre-push commit. A failed CI run does not
promote a rejected contract to the compatibility baseline. This lets a repair
restore an older response shape while still checking every change since the last
accepted contract. If no successful ancestral run is available, CI retains the
ordinary comparison base. Pull requests continue to compare with their target
branch. The general Wiki change scope still uses the immediate push base.

An explicitly approved coordinated client release may record its reviewed
transition in `policies/api-compatibility-acceptance.json`. This is an exact
acceptance record, not a new baseline: it names the original base commit,
normalized SHA-256 fingerprints of both the old and new OpenAPI and payload
snapshots, and every accepted change's kind, location, description and dimension.
The report retains the full `breakingCount` and separately reports accepted and
unaccepted breaks. `-FailOnBreaking` still rejects every unaccepted break. A
different baseline, either changed snapshot, changed identity, missing payload
or stale change list cannot inherit the acceptance; malformed records fail closed.
Synthetic comparisons never load a repository release decision.

The transition from `e3f1feca402a24a907765754603b996cb4cf9988` removes the
optional account username from profile writes, user and admin responses, and
recipe comment authors. The manifest covers four OpenAPI properties, four
corresponding HTTP DTO properties and three payload keys. Telegram sign-in
keeps the provider-supplied username. Two more changes allow a null
`activityLevel` in user and admin responses. The web, admin and bot SDKs
preserve that distinction until the user selects an activity level.

The fourteenth change adds the required `days` collection to the statistics
summary response. Serve it before upgrading readers that require daily data.
Roll back those readers before reverting the server.

Update the API, web client, PWA, admin client and Telegram bot together. Stop
old writers before applying the Users migrations. Refresh installed clients
and open tabs. Rolling back the schema recreates an empty username column
and assigns Moderate to accounts with no activity level.
A new baseline or snapshot pair requires a fresh review.

The guard understands both a raw OpenAPI document and this repository's compact
`Endpoints` contract snapshot. Property presence determines the format, so a
valid compact snapshot with an empty `Endpoints` array still compares its
component schemas instead of being misclassified as raw OpenAPI. The full compact snapshot records component
schema properties used by request and response bodies. It also records query-
and path-parameter name, location, requiredness, type, format, default,
validation limits and enum values. Every request and successful response media
type includes its schema type, format or reference, array item and dictionary
value shape, nullability, and documented response headers. Snapshot equality
keeps all of those details review-visible, and the semantic compatibility guard
classifies changes across those shapes and documented response codes. The guard classifies
removed parameters, newly required parameters, requiredness increases, and
shape changes as breaking; new optional parameters are additive. Widening or
removing an integer/number parameter's minimum or maximum is additive when every
other schema constraint stays unchanged. Narrower bounds, changed types or
defaults, and mixed widening/narrowing remain breaking. It also compares serialized key sets in
`payload-contract-snapshots.json`, so response-field additions remain visible
when the compact endpoint snapshot has no component schemas. It reports removed
paths, operations, documented responses, and incompatible parameter,
request-body, response-schema, media-type, and response-header changes as
breaking. New paths, operations, optional parameters, media types, response
headers, documented responses, and component schemas are additive. It is a
focused compatibility gate, not a substitute for integration tests or review of
schema semantics, authorization, error shapes, and status-code behavior.

Structural and behavioral compatibility are reported separately. For example,
adding a documented `413` response is not schema-breaking, but it is marked as
a `behavioral-restriction` because request sizes accepted by the previous
version may now be rejected. Such restrictions require an explicit behavior and
rollout review even when `-FailOnBreaking` remains green.

For authentication-provider linking, review the anonymous login operation and
the authenticated linking operation together. A new linking route may be
additive while newly documented `409` outcomes still require frontend handling
and updated focused/full OpenAPI snapshots.

Raw OpenAPI schema comparison classifies optional properties as additive and
removed properties, newly required properties, type/format/reference changes,
array item changes, and nullability changes as breaking. Component schemas and
their properties also include enum, numeric, string and container restrictions,
including nested property/item shapes. Enum order does not change the contract.

For legacy compact snapshots without component schemas, the guard also compares
changed `*HttpModel.cs`, `*HttpRequest.cs`, and `*HttpResponse.cs`
primary-constructor properties. Nullable or defaulted
additions are additive; required additions, removals, requiredness changes, and
type changes are breaking. DTO findings include their source path as
provenance and complement rather than replace runtime serialization snapshots.
DTO declarations are parsed by the repository Roslyn extractor, including
attribute-based serialized names; method locals and comments cannot become
false HTTP properties.

DTO selection compares tracked changes with the requested Git baseline.
Git glob pathspecs include both root-level and nested presentation DTOs.
An ordered NUL-delimited name/status stream preserves Unicode and spaced paths,
including repeated statuses and rename pairs, without Git's display quoting.
Physical discovery supplements that diff with files absent from the baseline, including
unstaged module and legacy presentation DTOs and ignored move destinations.
An unchanged baseline DTO is neither parsed again nor reported as newly added.
Generated `bin` and `obj` sources remain excluded. Git renames preserve identity.
Untracked destinations require a single exact-content match. For tracked moves
between modules that Git reports as deletion and addition, the checker also
recognizes a unique source and destination with the same module-relative path
when only the folder-derived file-scoped namespace changed. Roslyn still
compares the paired DTOs. Ambiguous moves and other edits to delete/add pairs
retain removal and addition findings. The regression exercises these cases in
a real isolated Git repository with the production Roslyn parser.
