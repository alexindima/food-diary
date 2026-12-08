# Export Application Guidelines

## Scope

Rules for `Modules/Export/Application/`.

## Boundary

- Own diary and cycle export queries, validation, file-result models, and CSV generation.
- Consume Cycles and Meals only through their application-level read capabilities.
- Reference Cycles Domain.Contracts directly for cycle enums already exposed by those read models; do not acquire Cycles aggregates or repositories.
- Reference Meals Domain.Contracts directly for MealType already exposed by diary read models; preserve CSV formatting and continue to use existing read capabilities.
- Reference Identity Application.Abstractions directly for the existing AuthenticationInputLimits constants used by sensitive-cycle validation; const inlining must not hide the owning project dependency.
- Keep PDF rendering implementations in the sibling Export Infrastructure project and HTTP controllers in Presentation; neither belongs in Application.
- Do not reference the core `FoodDiary.Application` project.

## Commands

- Build: `dotnet build Modules/Export/Application/FoodDiary.Modules.Export.Application.csproj`
- Tests: `dotnet test Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/FoodDiary.Modules.Export.Application.Tests.csproj`
- Guardrails: `dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj`

Use the canonical project name as the namespace root and match folders. Projects are siblings. Public owner use cases are Contracts requests dispatched through ISender; keep outbound source ports and reusable algorithms separate. Preserve authorization, cancellation, wire shapes and persistence semantics.

Diary export accepts UTC instants with an opt-in exclusive upper boundary. For a named zone, project each instant using the offset on that date and build PDF buckets from the local calendar dates. The legacy inclusive boundary, fixed-offset inference, overflow checks and cycle export calendar dates are preserved. Keep the 366-day limit and sensitive-cycle credential checks.
