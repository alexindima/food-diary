# Email templates

Follow the [module guidelines](../AGENTS.md). The catalog owns reusable localized
content, activation, revisions, the persistence model and the one-minute cache.
The three hosts compose `AddEmailTemplatesModule`. Admin owns its authorized
HTTP surface and audit. Message-specific tokens, links and built-in defaults
stay with the caller. The shared email outbox and transport stay in Shared.

- Dispatch requests through `ISender` using `FoodDiary.Modules.EmailTemplates.Contracts`.
  `GetActiveEmailTemplateQuery` reads the exact active key and locale without the
  delivery cache. `ResolveEmailTemplateQuery` normalizes the key and locale and
  falls back to active English content. A miss returns null. Cached content and
  misses can persist for one minute after edits.
- `UpsertEmailTemplateCommand` stages changes in the caller's transaction.
  Keep key/locale uniqueness, unchanged-content detection and revision capture.
  Read history newest first, limited to 50 items. Do not commit inside the handler.
- `EmailTemplatesDbContext` participates through `IModuleContextFactory` and
  the live transaction coordinator. Apply the same model in FoodDiaryDbContext.
  Migrations and the snapshot remain central.
- Run the tests under `tests/`, the Admin, Identity and Dietologist consumers
  and the architecture suite. For PostgreSQL checks prepare Docker as described
  in [the repository guide](../../AGENTS.md), then run
  [shared context tests](../../Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/SharedIdentityContextIntegrationTests.cs).
