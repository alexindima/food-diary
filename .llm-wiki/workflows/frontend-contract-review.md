---
id: workflow.frontend-contract-review
title: Frontend contract review
kind: workflow
status: current
sources:
  - .llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1
  - .llm-wiki/tools/Find-LlmWikiFrontendContract.ps1
  - .llm-wiki/tools/Get-LlmWikiFrontendRuntimeOwner.ps1
  - FoodDiary.Web.Client/AGENTS.md
  - docs/frontend/API_SDK.md
---

# Frontend contract review

For an edit token, check both generated models and trace the token back to
the selected form. The admin prompt adapter requires a revision on reads
and allows an absent expected revision on creation. A conflict must leave
the draft accessible until the editor chooses to reload.

Component records include existing resources declared through `styleUrl` and
`styleUrls`. Runtime ownership recommends these actual paths, including shared
stylesheets, rather than assuming a same-name SCSS file. Exact directory inputs
stay within that component directory; declaration and render-chain evidence
still need confirmation in current source.

For a changed component, query its selector, inputs, outputs, template, direct spec, translations, and API calls:

```powershell
./.llm-wiki/wiki.ps1 ui -FrontendView components -Query Autocomplete
./.llm-wiki/wiki.ps1 ui -FrontendView consumers -Query fd-ui-autocomplete
./.llm-wiki/wiki.ps1 brief -ChangedPath FoodDiary.Web.Client/projects/fd-ui-kit/src/lib/autocomplete/fd-ui-autocomplete.ts
```

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

Preserve or explicitly migrate public inputs and output payloads. Exercise loading, empty, error, disabled, and permission states where relevant. Verify accessible naming, semantics, keyboard navigation, focus transitions, and error announcements. Shared UI-kit changes need consumer-aware rendered evidence at representative viewport sizes.

Multi-step authentication flows should also trace transient state across
components, services, and navigation. Legacy-source API-call discovery covers direct
`HttpClient` calls and `get/post/put/patch/delete` helpers invoked by classes
extending `ApiService`. Inherited calls record the owning public method, base
URL expression, endpoint argument, and combined URL expression, so queries such
as `linkGoogle` and `google/link` resolve the same call.

For generated user SDK calls, also follow the feature adapter to the concrete
generated method, the owning `FoodDiary.Web.Client/api-sdk/user.openapi.json` or
`admin.openapi.json` contract and its scope manifest. The index resolves both
manifests without importing either application's implementations into the other.
The SDK carries wire DTOs; application models and response/error normalization
remain in adapters. Regenerate after API changes and run `npm run sdk:check:api`
to verify the live contract alongside the usual feature tests and compiler.

Run `npm run check:api-client-usage` when reviewing API adapters or transport
exceptions. This guard rejects manual HTTP entrypoints in both apps; its reviewed
exceptions are method/verb/target-specific. A new request in an upload or
translation file remains subject to the rule. Generated-code drift checks and
behavioral tests remain separate verification obligations.

Angular signal contracts include typed and inferred `input()` / `output()`
members, including nested generic types such as `input<readonly Item[]>([])`.
`model()` and `model.required()` contribute an input and the implicit
`<name>Change` output. Consumer edges include both sides of `[(name)]` bindings.
Consumer edges record the bindings that each template actually uses. Main-app
components under `src/app/components/shared` are classified as `shared`, while
feature consumers retain their `/features/<name>/` ownership. Direct
`HttpClient` discovery also accepts fluent calls split across lines, such as
`this.http` followed by `.post(...)`.

For an end-to-end component view, use:

```powershell
./.llm-wiki/wiki.ps1 trace -Query AiPhotoPreviewComponent -TraceView Frontend
```

This adds upstream component consumers, routes, AI facade/service dependencies,
HTTP calls, selector contracts, and nearby specs to the contract-level view.

Account-settings components that expose external sign-in providers should treat
provider status as a public UI contract: review the profile response field, the
connected and unconnected render branches, the credential output, the consuming
page, and the unavailable-provider fallback together. Keep the provider
credential transient and route the HTTP mutation through the owning facade.
