# AI Application Module Guidelines

## Scope

Rules for `Modules/Ai/Application/`.

## Boundary

- Own AI use cases, quota policy, prompt previews and tests, usage projections, and application telemetry.
- Consume image and user capabilities only through their narrow owner contracts.
- Dispatch `ResolveAiPromptQuery` inside the operation deadline unless a test draft supplies the prompt. Compose workbench response schemas in Ai from the uncached `GetAiPromptScenarioTemplatesQuery` result.
- Keep provider SDKs, HTTP clients, and persistence implementations outside this project.
- Do not reference the legacy `FoodDiary.Application` project.

RecipeImport/Commands contains the text and video import slices. Both check current-user access before invoking OpenAiFoodService. Supplied recipe text takes precedence over downloads. Use RecipeSourceUrlPolicy for attribution and pass the original URL to the reader when text is absent. Video transcription and recipe parsing retain separate quota reservations and usage reconciliation.

## Commands

- Build: `dotnet build Modules/Ai/Application/FoodDiary.Modules.Ai.Application.csproj`
- Tests: `dotnet test Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/FoodDiary.Modules.Ai.Application.Tests.csproj`

OpenAiFoodService reads the Users AI profile once per provider operation, inside its deadline; handlers do not reread it. The same profile supplies language, consent and quota limits. Preserve validation, image ownership and caller cancellation.
