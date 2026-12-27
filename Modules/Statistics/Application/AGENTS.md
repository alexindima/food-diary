# Statistics Application Guidelines

## Scope

Rules for `Modules/Statistics/Application/`.

## Boundary

- Own statistics queries, summary composition, response models, and date-range normalization.
- Dispatch nutrition and water reads through Meals.Contracts and Hydration.Contracts. Consume body metrics and user capabilities through their owner contracts.
- For diary statistics, resolve access and the calendar once inside the read snapshot. Send the same `LocalDayIntervals` to `ReadMealNutritionByDayQuery` and `ReadHydrationByDayQuery` sequentially. Keep empty and skipped dates, their dated goals and the full calendar-day denominator.
- Keep persistence implementations and HTTP transport outside this project.
- Do not reference the legacy `FoodDiary.Application` project.
- Use canonical `FoodDiary.Modules.Statistics.<Project>` assembly identities and folder namespaces.

## Commands

- Build: `dotnet build Modules/Statistics/Application/FoodDiary.Modules.Statistics.Application.csproj`
- Tests: `dotnet test Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/FoodDiary.Modules.Statistics.Application.Tests.csproj`

Current module convention: all projects use `FoodDiary.Modules.Statistics.<Project>` assembly identities and namespaces matching their folders, including tests. Preserve historical migration metadata and database/HTTP contracts during namespace moves.

StatisticsInstantPeriod and StatisticsBodyPeriod retain separate instant versus calendar-read semantics. Preserve existing normalization of Unspecified timestamps, timezone-aware period limits, body-date fallback and endpoint inclusion. Preserve the exact half-open UTC boundaries of local diary days, including 23- and 25-hour days.
