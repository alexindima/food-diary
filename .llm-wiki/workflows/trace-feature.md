---
id: workflow-trace-feature
title: Trace an existing feature
kind: workflow
status: current
summary: Follow a backend request or frontend component through consumers, dependencies, routes, HTTP calls, and tests.
tags:
  - workflow
  - trace
  - backend
  - frontend
sources:
  - .llm-wiki/tools/Find-LlmWikiTraceCandidates.ps1
  - .llm-wiki/tools/Find-LlmWikiTrace.ps1
  - .llm-wiki/tools/Find-LlmWikiFrontendTrace.ps1
  - .llm-wiki/tools/Test-LlmWikiFrontendTraceQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiTraceOutput.ps1
  - .llm-wiki/tools/code-graph-frontend-trace.mjs
  - .llm-wiki/tools/code-graph-trace-scope.mjs
  - .llm-wiki/tools/Test-LlmWikiTraceScope.mjs
  - .llm-wiki/tools/Build-LlmWikiFrontendIndex.ps1
  - .llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1
---

# Trace an existing feature

For broad requests such as `trace user flow for meals`, inspect
`entryCandidates` first. The tool leaves `chain` empty until you rerun the
trace with an exact symbol or endpoint. Use `-Module` to narrow ambiguous names.

With `-Fast`, a PascalCase identifier query with no graph matches returns an
explicit `status: no-match`, warnings, and recovery steps without a full source
scan. This means no indexed match in the requested scope, not proof that a
feature is absent. `-FullTrace` retains the explicit source-scan route. Snapshot
preparation still validates the graph before lookup; stale/unavailable failures
are not converted into a no-match result.

Backend graph filtering applies to exact matches as well as ranked candidates;
an identically named frontend method cannot satisfy `-TraceView Backend`.
Semantic backend traces include module-owned presentation mappings and follow
the mapped `HttpRequest` or `HttpQuery` type to controllers within the same feature. The
`mapping-type` confidence records this evidence separately from direct command
references; it remains navigation rather than runtime call-graph proof.

Use this before changing an existing command, query, or Angular component:

```powershell
./.llm-wiki/wiki.ps1 trace -Query StartPremiumTrial
./.llm-wiki/wiki.ps1 trace -Query "dietologist invitation email link"
./.llm-wiki/wiki.ps1 trace -Query AiPhotoPreviewComponent
```

The default `-TraceView Auto` selects frontend trace when the query resolves an
indexed frontend symbol and otherwise falls back to the backend request trace.
Use `-TraceView Frontend` or `-TraceView Backend` to force a view. Use
`-Format Json` when another tool or agent will consume the result.

The backend source scan prunes `obj`, `bin`, `.artifacts`, `TestResults`, and
`Migrations` directories before descending into them. It retains visible,
untracked C# sources and the prior generated-file exclusions, without following
directory symlinks. The candidate ranking and trace output are unchanged.
Exclusions apply to descendant directory names; a repository remains searchable
when its own location is nested under an ancestor such as `.artifacts`.
When a handler is visible but its request declaration is absent, the source trace
keeps `requestDefinition: null` and includes only resolved paths in `impact.paths`.
This remains valid under strict PowerShell mode; the handler path is retained.

Backend-oriented natural-language queries automatically use the SQLite graph
when they contain terms such as SMTP, persistence, readiness, outbox, hosted
service, or telemetry. Narrow ambiguous searches explicitly with `-Layer
Backend`, `-Module MailInbox`, `-PathPrefix 'Services/MailInbox/'`, and optional
`-SymbolKind HostedService|Service|Handler|Controller|Repository`. A broad
graph result returns ranked candidates with confidence and concrete scoring
reasons. Candidate filters retain an explicit backend/frontend layer and use the
owning module root or project. The `Recipes` feature folder in Ai's presentation
project still belongs to `Ai`.
A named backend module on the fast graph route defaults to backend candidates
unless a frontend view is explicitly requested. Test candidates remain ranked
after production. These scope rules do not change the context-search ranking or
quality thresholds; exact-symbol tracing may still show cross-module consumers.

Text output is compact by default: one best match, bounded direct consumers,
routes, calls, and tests. Use `-FullTrace` only when broad dependency discovery
is intentional. JSON remains complete so composed tools do not lose evidence.

Backend queries may be exact request names or short natural-language descriptions.
Terms are normalized through common English and Russian aliases, then candidates
are ranked by matches in request names, handlers, paths, and handler source.
Exact request and handler names rank ahead of longer names containing the query.
JSON output includes the score and matched terms so agents can calibrate trust.

When request declarations share a name, semantic trace uses the handler's namespace,
imports, aliases, or qualified type reference to resolve the definition. References
to the same-named requests and handlers are scoped before attaching tests and
consumers. If the declaration remains ambiguous, `requestDefinition` is null and
`requestDefinitionCandidates` lists the possibilities.

The request, handler, dependency, implementation, and test links are derived from
explicit C# contracts. Presentation links are marked `direct` when the request type
is referenced and `heuristic` when the controller uses an HTTP mapping extension.
Confirm heuristic links before editing.

Frontend trace starts from an indexed symbol or selector and attaches component
contracts and selector bindings by exact class and source file. It walks component
consumers and source-resolved relative value imports within the selected app
feature, plus existing app-local AI dependencies. Dependency edges include their
importing file. HTTP calls and nearby tests are indexed evidence from the linked
files. Type-only imports, barrel or alias resolution, and runtime DI choices
require separate inspection.

Direct literal Angular routes include the component binding and source chain from
the app route through supported `loadChildren` and `loadComponent` imports.
For lazy route arrays, the chain follows the selected named or default export,
including when one file exports different route arrays for different mount paths.
`route-component-local` marks a direct declaration with no resolved app route.
When there is no precise component binding, `feature-scope` identifies route hints
from the same app and feature. Computed routes and route guards still require
source inspection. Source-resolved relationships require the frontend npm dependencies.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

Semantic source traces follow one same-namespace interface-inheritance hop when
interface names are unambiguous. Implementation candidates include concrete
declarations with multiline base lists. Abstract types and test support project
declarations are omitted from the production candidates. Implementation entries
expose `viaContract` and `evidence: source-declaration`. `traceDepth`, `limitations`, and
`unresolvedDependencies` prevent a bounded result from implying a complete
runtime chain. One additional primary-constructor service hop is exposed in
`nestedDependencies`, with parent paths, contract names, source candidates, and
explicit unresolved or multiple-candidate status. Expansion stops after 12 direct
implementations, 24 dependency entries, and four targets per entry; truncation is
reported. Deeper services, conventional constructors, DI factory choices, and
external/framework implementations require separate inspection. These semantic fields apply to the
explicit source scan (`-FullTrace`), not an expanded traversal of fast MCP graph results.

Qualified static mapping calls returning the exact request type are followed
within the same feature with `mapping-method` evidence and the method name.
