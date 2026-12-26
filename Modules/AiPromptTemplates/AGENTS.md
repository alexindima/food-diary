# AI prompt templates

Follow the [module guidelines](../AGENTS.md). This module owns the prompt catalog,
supported variables, localized text, activation, version history, persistence and
the five-minute cache. Web API, Initializer and JobManager register
`AddAiPromptTemplatesModule`. Admin owns HTTP, access checks and audit.
Ai builds provider requests and response schemas, renders previews and runs tests.
Keep image access, consent and quota checks in Ai. Never call a live provider
during verification.

- Dispatch requests through `ISender` with `AiPromptTemplates.Contracts`.
  Share `AiPromptCatalog` with the Ai workbench so variable validation and built-in
  prompts remain consistent. Keep each language and key distinct in the cache.
- `ResolveAiPromptQuery` uses `LanguageCode.FromPreferred`. Select an active prompt
  in that locale, then active English, then the built-in text or the key itself.
  The singleton provider creates a scope on cache misses. Edits may take up to
  five minutes to reach runtime calls.
- `GetAiPromptScenarioTemplatesQuery` reads all supported key and locale pairs in
  a single uncached projection, including inactive entries. Keep the catalog page
  query and the newest 50 revisions separate from this workbench query.
- `UpsertAiPromptCommand` stages writes in its caller's transaction. Load the
  tracked aggregate once. Preserve the expected revision check, change history
  and PostgreSQL `xmin` protection. Text changes increment the version. Activation
  changes also affect the revision. Translate only unique violations on
  `public.AiPromptTemplates` for `IX_AiPromptTemplates_Key_Locale` into concurrency
  errors. The caller rolls back failed inserts and disposes the scope.
- Register one scoped repository for both the read-model and write ports.
  `AiPromptTemplatesDbContext` participates through `IModuleContextFactory`.
  Bind each operation to the coordinator's current transaction. Apply the same
  mapping in the central context, which owns migrations and the snapshot.
- Run the module, Ai, Admin and architecture tests. Prepare Docker as described
  in [the repository guide](../../AGENTS.md) before running the PostgreSQL
  repository and shared transaction tests and the Web API prompt revision
  and workbench tests.
