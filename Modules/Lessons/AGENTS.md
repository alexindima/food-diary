# Lessons Logical Module Guidelines

## Scope

Rules for `Modules/Lessons/`.

## Boundaries

- Own nutrition lessons, user lesson progress, application use cases, administration contracts, persistence ports, adapters, and EF configuration.
- Keep the real application assembly at `Application/FoodDiary.Modules.Lessons.Application.csproj`; do not create a root wrapper project.
- External business modules consume only `Contracts`; repository ports and persistence projections remain internal module abstractions.
- Shared lesson IDs/enums belong to Domain.Contracts; consumer Contracts never reference aggregate-bearing Domain.
- Administration capabilities return immutable LessonAdminReadModel snapshots. Never return NutritionLesson aggregates to consumers; construct and mutate them only inside Lessons.
- Keep the shared `FoodDiaryDbContext`, historical migrations, and model snapshot in central Infrastructure.
- Composition roots register the complete module through Infrastructure's `AddLessonsModule` facade.

## Tests

- Keep Lessons-owned application, domain, and infrastructure adapter tests under `Modules/Lessons/tests`.
- Keep shared DbContext, migrations, achievement composition, HTTP, host, architecture, and cross-module scenarios in central test projects.

## Error ownership

Feature error factories belong to their existing owner contracts; call them directly.
The corresponding central Errors facades are retired. Preserve exact codes, messages,
kinds and parameter formatting. Reference the owner explicitly; this grants no foreign
repository or aggregate capability. See docs/ai/feature-error-retirement.md.

## Scalar persistence boundary

PersistenceModel uses Users.Domain.Contracts for UserId. Its foreign User Cascade
relationship is composed by LessonsCrossModuleRelationships in central
Infrastructure after owned models. Keep local mappings and same-owner relationships
unchanged; do not restore a Users.Domain dependency to the model.

Lessons owns `NutritionLesson`, `UserLessonProgress` and `LessonCategoryDefinition`
in its runtime `LessonsDbContext`. Each `(Locale, Category)` pair has its own label,
icon and color. The repository keeps publication filters, locale selection and
completion counts together. Shared unit-of-work saving, central migrations and
User cascade relationships remain unchanged (ADR 0040).

Use canonical FoodDiary.Modules.Lessons project identities and folder namespaces, including tests. Projects are siblings. Preserve historical migration metadata and relational schema.

MarkLessonRead runs the progress check, insert and achievement evaluation enqueue inside ILessonProgressTransactionRunner. Infrastructure acquires a transaction-scoped advisory lock for the user/lesson pair before reading progress. The shared coordinator saves and commits both owner contexts; do not enqueue outside that transaction or rely on a check-then-insert without serialization.
