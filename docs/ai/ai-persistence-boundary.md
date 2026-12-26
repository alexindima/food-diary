# AI persistence boundaries

## Recognition and usage

AI PersistenceModel uses only its own Domain, Users.Domain.Contracts and the ID-only Images.Contracts. It no longer references Users.Domain or Images.Domain.

FoodDiary.Infrastructure/Persistence/Composition/AiCrossModuleRelationships.cs composes the three User foreign keys (AiUsage, AiQuotaPeriod, FoodRecognitionJob) and the FoodRecognitionJob image foreign key after all module model registrations. User links retain Cascade; the image link retains ClientNoAction. AI still owns entity declarations, scalar mappings, conversions, indexes, check constraints and same-owner relationships. Internal records remain internal using the existing friend assembly.

AiDbContext owns recognition and usage persistence. Quota and job stores use independent short transactions. Central Infrastructure references Ai.Domain for its consumed entity types. See ADR 0031 and [scalar persistence boundaries](scalar-persistence-boundaries.md).

## Prompt templates

[AiPromptTemplates](../../Modules/AiPromptTemplates/AGENTS.md) owns `AiPromptTemplate` and its `AiPromptRevision` collection. `AiPromptTemplatesDbContext` and the central `FoodDiaryDbContext` apply the same mappings for `AiPromptTemplates` and `AiPromptRevisions`. Migration history and the snapshot stay central. The split preserves the relational schema and public API.

`AddAiPromptTemplatesPersistence` creates the scoped runtime context with `IModuleContextFactory`. Its read and write ports share one repository that synchronizes with the coordinator's current transaction before each operation. Admin owns the commit. The handler checks the editor revision against the tracked template. PostgreSQL `xmin` protects competing updates. For competing creates the context translates only a unique violation of `IX_AiPromptTemplates_Key_Locale` on `public.AiPromptTemplates` into a concurrency conflict.

`SharedAiContextIntegrationTests` verifies prompt model ownership, commit and rollback in PostgreSQL. The singleton prompt provider opens a scope on cache misses. See [runtime selection and workbench reads](ai-ownership-inventory.md#admin-prompt-workbench).

## Verification

Validation requires the exact project-reference matrix, a compiled-assembly test rejecting foreign Domain references in AI PersistenceModel, the existing no-pending-model-changes check, and PostgreSQL recognition/quota regression tests. No schema migration should be generated. Do not replace typed relationships with string-based entity names to evade dependencies.
