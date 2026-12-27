---
id: generated.application-modules
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Application Modules

This index unifies 0 folder modules and 37 extracted application modules.
Business-module edges, abstraction contracts, adapter consumers, and runtime composition
are reported separately; `none observed` never means proven isolation.

| Module | Role | Business deps | Contract deps | App consumers | Host consumers | Enforcement |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [Admin](admin.md) | orchestrator | 11 | 11 | 0 | 3 | assembly-isolated |
| [Ai](ai.md) | aggregate-owner | 3 | 3 | 2 | 3 | assembly-isolated |
| [AiPromptTemplates](ai-prompt-templates.md) | aggregate-owner | 0 | 1 | 2 | 3 | project-reference-matrix |
| [Billing](billing.md) | aggregate-owner | 3 | 3 | 1 | 3 | project-reference-matrix-and-module-boundary-tests |
| [BodyMetrics](body-metrics.md) | aggregate-owner | 1 | 1 | 5 | 3 | project-reference-matrix-and-module-boundary-tests |
| [ContentReports](content-reports.md) | aggregate-owner | 1 | 1 | 1 | 2 | project-reference-matrix |
| [Cycles](cycles.md) | aggregate-owner | 2 | 2 | 2 | 2 | project-reference-matrix |
| [DailyAdvices](daily-advices.md) | aggregate-owner | 1 | 1 | 2 | 3 | project-reference-matrix |
| [Dashboard](dashboard.md) | read-composer | 10 | 10 | 0 | 3 | project-reference-matrix |
| [Dietologist](dietologist.md) | aggregate-owner | 3 | 3 | 1 | 3 | project-reference-matrix |
| [EmailTemplates](email-templates.md) | aggregate-owner | 0 | 1 | 4 | 3 | project-reference-matrix |
| [Exercises](exercises.md) | aggregate-owner | 1 | 1 | 2 | 3 | project-reference-matrix |
| [Export](export.md) | read-composer | 3 | 3 | 0 | 4 | project-reference-matrix |
| [Fasting](fasting.md) | aggregate-owner | 2 | 2 | 1 | 3 | project-reference-matrix |
| [Favorites](favorites.md) | aggregate-owner | 1 | 4 | 3 | 3 | project-reference-matrix |
| [FeatureRollouts](feature-rollouts.md) | aggregate-owner | 1 | 1 | 0 | 3 | project-reference-matrix |
| [Gamification](gamification.md) | aggregate-owner | 2 | 2 | 3 | 3 | project-reference-matrix |
| [Hydration](hydration.md) | aggregate-owner | 2 | 2 | 3 | 2 | project-reference-matrix |
| [Identity](identity.md) | aggregate-owner | 3 | 3 | 1 | 3 | project-reference-matrix-and-module-boundary-tests |
| [Images](images.md) | aggregate-owner | 1 | 1 | 4 | 3 | project-reference-matrix |
| [Lessons](lessons.md) | aggregate-owner | 2 | 2 | 1 | 2 | project-reference-matrix-and-module-boundary-tests |
| [Marketing](marketing.md) | aggregate-owner | 1 | 1 | 1 | 3 | project-reference-matrix-and-module-boundary-tests |
| [MealPlanning](meal-planning.md) | aggregate-owner | 2 | 4 | 0 | 3 | project-reference-matrix |
| [Meals](meals.md) | aggregate-owner | 7 | 7 | 8 | 3 | project-reference-matrix |
| [Notifications](notifications.md) | aggregate-owner | 1 | 1 | 5 | 3 | project-reference-matrix |
| [OpenFoodFacts](open-food-facts.md) | aggregate-owner | 0 | 0 | 1 | 3 | project-reference-matrix |
| [Products](products.md) | aggregate-owner | 6 | 6 | 3 | 3 | project-reference-matrix |
| [RecentItems](recent-items.md) | aggregate-owner | 0 | 0 | 3 | 3 | project-reference-matrix |
| [RecipeCommunity](recipe-community.md) | aggregate-owner | 3 | 3 | 0 | 3 | project-reference-matrix |
| [Recipes](recipes.md) | aggregate-owner | 5 | 5 | 2 | 3 | project-reference-matrix |
| [Statistics](statistics.md) | read-composer | 4 | 4 | 0 | 3 | project-reference-matrix |
| [Tdee](tdee.md) | read-composer | 4 | 4 | 1 | 3 | project-reference-matrix |
| [Usda](usda.md) | reference-data-owner | 1 | 2 | 1 | 3 | project-reference-matrix-and-module-boundary-tests |
| [Users](users.md) | aggregate-owner | 0 | 1 | 32 | 3 | project-reference-matrix-and-module-boundary-tests |
| [Wearables](wearables.md) | aggregate-owner | 1 | 1 | 0 | 3 | assembly-isolated |
| [WeeklyCheckIn](weekly-check-in.md) | aggregate-owner | 4 | 4 | 0 | 2 | project-reference-matrix |
| [WeeklyGoals](weekly-goals.md) | aggregate-owner | 3 | 3 | 0 | 3 | project-reference-matrix |
