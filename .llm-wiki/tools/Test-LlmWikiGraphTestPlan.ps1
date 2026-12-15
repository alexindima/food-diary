[CmdletBinding()]
param([switch]$SkipRefresh)

$ErrorActionPreference = 'Stop'
$planner = Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1'
$resourcePlan = & $planner -ProposedPath 'FoodDiary.Web.Client/src/app/features/statistics/components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.html' -SkipRefresh:$SkipRefresh -Format Json | ConvertFrom-Json
if ('FoodDiary.Web.Client/src/app/features/statistics/components/statistics-nutrition-trend-card/statistics-nutrition-trend-card.spec.ts' -notin @($resourcePlan.required)) { throw 'Fast planning lost the component test for an explicit template resource.' }
$rankingPlan = & $planner -ProposedPath '.llm-wiki/policies/context-search-ranking.json' -SkipRefresh -Format Json | ConvertFrom-Json
if ('Tooling/tests/FoodDiary.Development.Mcp.Tests/SqliteWikiContextSearchTests.QueryPreparation.cs' -notin @($rankingPlan.required)) { throw 'Fast planning omitted the ranking reader rejection tests.' }
# The mixed Meals flow used by development-context has more downstream tests
# than the bounded response. Its service test must survive that boundary.
$scope = @(
    'Modules/Meals/Application/Services/MealNutritionCalculator.cs'
    'Modules/Meals/Application/Services/MealNutritionService.cs'
    'Modules/Meals/Infrastructure/Persistence/Meals/MealNutritionStatisticsReadService.cs'
    'FoodDiary.Web.Client/src/app/features/meals/components/manage/meal-manage-form.ts'
    'Modules/Meals/Application/Queries/ReadMealNutritionStatistics/ReadMealNutritionStatisticsQueryHandler.cs'
    'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.cs'
    'Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs'
    'Modules/Meals/Application/Commands/RepeatMeal/RepeatMealCommandHandler.cs'
    'Modules/Meals/Application/Commands/UpdateMeal/UpdateMealCommandHandler.cs'
    'Modules/Meals/Application/Services/MealProductNutritionReadService.cs'
    'Modules/Recipes/Application/Services/RecipeNutritionUpdater.cs'
    'Modules/Recipes/Application/Services/RecipeNutritionCalculator.cs'
)
$plan = & $planner -ProposedPath $scope -Limit 12 -SkipRefresh:$SkipRefresh -Format Json | ConvertFrom-Json
$nutritionTest = 'Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealNutritionServiceTests.cs'
if (@($plan.recommended) -notcontains $nutritionTest) {
    throw 'Bounded Meals test plan omitted MealNutritionServiceTests in favor of broad downstream consumers.'
}
if (@($plan.required) -notcontains 'FoodDiary.Web.Client/src/app/features/meals/components/manage/meal-manage-form.spec.ts' -or
    @($plan.required) -notcontains 'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PresentationBoundaryIntegrationTests.cs' -or
    @($plan.required) -contains $nutritionTest -or @($plan.recommended).Count -gt 12) {
    throw 'Owning-test priority changed direct-test classification or exceeded the response bound.'
}
$recipePlan = & $planner -ProposedPath 'Modules/Recipes/Application/Services/RecipeNutritionCalculator.cs' -Limit 1 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($recipePlan.recommended) -notcontains 'Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/RecipeNutritionCalculatorTests.cs') {
    throw 'Owning-test priority did not generalize to the Recipes calculator at Limit=1.'
}
$recipeDirectoryPlan = & $planner -ProposedPath 'Modules/Recipes/Application' -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($recipeDirectoryPlan.recommended | Where-Object { $_ -match 'RecipesFeatureTests\.cs$' }).Count -ne 1 -or
    @($recipeDirectoryPlan.required | Where-Object { $_ -match 'RecipesFeatureTests\.cs$' }).Count -ne 0) {
    throw 'Directory-scoped Recipes plan dropped its existing feature test while prioritizing file-scoped owners.'
}
foreach ($moduleName in @('Meals', 'Recipes')) {
    $directoryPlan = & $planner -ProposedPath "Modules/$moduleName/Application" -Limit 1 -SkipRefresh -Format Json | ConvertFrom-Json
    if (@($directoryPlan.recommended).Count -ne 1 -or
        -not ([string]$directoryPlan.recommended[0]).StartsWith("Modules/$moduleName/tests/", [StringComparison]::Ordinal) -or
        @($directoryPlan.required).Count -ne 0) {
        throw "Bounded directory test plan omitted $moduleName owner tests or changed direct-test classification."
    }
}
$crossModule = @(
    'Modules/Images/Application/Commands/CleanupOrphanImages/CleanupOrphanImagesCommandHandler.cs'
    'Modules/Ai/Infrastructure/Persistence/AiQuotaRepository.cs'
    'Modules/Notifications/Infrastructure/Persistence/NotificationRepository.cs'
    'Modules/Notifications/Application/Commands/CleanupExpiredNotifications/CleanupExpiredNotificationsCommandHandler.cs'
    'Modules/Meals/Application/Commands/UpdateMeal/UpdateMealCommandHandler.cs'
    'Modules/Recipes/Presentation/Mappings/RecipeHttpMappings.cs'
    'FoodDiary.ReadModel.Composition/Users/PersonalDataArchiveReader.cs'
)
$mixed = & $planner -ProposedPath $crossModule -Limit 9 -SkipRefresh -Format Json | ConvertFrom-Json
foreach ($test in @('CleanupOrphanImagesCommandHandlerTests', 'AiQuotaRepositoryTests', 'AiQuotaRepositoryIntegrationTests',
        'NotificationRepositoryTests', 'NotificationRepositoryIntegrationTests', 'NotificationsFeatureTests.MappingAndCleanup',
        'MealsFeatureTests.UpdateCommandTests', 'RecipeHttpMappingsTests', 'PersonalDataArchiveTests')) {
    if (-not ($mixed.recommended -like "*/$test.cs")) {
        throw "Fast mixed plan lost $test. Got: $($mixed.recommended -join ', ')"
    }
}
if (@($mixed.required).Count -ne 0 -or @($mixed.recommended).Count -gt 9) {
    throw 'Graph hints must remain bounded recommendations.'
}
$traceArguments = @{ Action = 'trace'; Layer = 'Backend'; Query = 'RecipeHttpMappings'; SkipRefresh = $true; Format = 'Json' }
$graph = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
$trace = & $graph @traceArguments -Module Recipes | ConvertFrom-Json
if (-not (@($trace.tests).path -like '*/RecipeHttpMappingsTests.cs')) {
    throw 'An exact backend mapping trace lost the test invoking its extension methods.'
}
$narrow = & $graph @traceArguments -PathPrefix 'Modules/Recipes/Presentation/' | ConvertFrom-Json
if (@($narrow.tests | Where-Object { $_ }).Count) { throw 'Trace test hints escaped an explicit source prefix.' }
Write-Host 'Fast graph test-plan regressions passed (mixed owners, integration, extensions, interface consumers and directory scope).'
