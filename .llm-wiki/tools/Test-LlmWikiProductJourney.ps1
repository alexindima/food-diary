[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$matcher = Join-Path $PSScriptRoot 'Find-LlmWikiProductJourney.ps1'
$cases = [ordered]@{
    'Как записать прием пищи?' = 'FD-MEAL'
    'Как записать приём пищи?' = 'FD-MEAL'
    'Куда сохраняется повторный платеж?' = 'FD-BILLING'
    'Куда сохраняется повторный платёж?' = 'FD-BILLING'
    'Как открыть историю веса?' = 'FD-WEIGHT'
    'Изменить цель веса' = 'FD-WEIGHT'
    'Почему не продлевается голодание?' = 'FD-FASTING'
    'Списалась оплата дважды' = 'FD-BILLING'
    'Как оплатить подписку?' = 'FD-BILLING'
    'Где отменить подписку?' = 'FD-BILLING'
    'Удалить запись воды' = 'FD-HYDRATION'
    'Показать прогноз цикла' = 'FD-CYCLE'
    'Что происходит после добавления продукта в завтрак?' = 'FD-MEAL'
    'Как узнать, куда уходят уведомления о голодании?' = 'FD-FASTING,FD-NOTIFICATIONS'
    'Какой канал отправляет напоминание выпить воды?' = 'FD-HYDRATION,FD-NOTIFICATIONS'
    'Кто обрабатывает приглашение диетолога?' = 'FD-DIET'
    'Последует ли повторная попытка отправки письма после сбоя?' = 'FD-MAIL'
    'Fasting notifications' = 'FD-FASTING,FD-NOTIFICATIONS'
    'email outbox' = 'FD-MAIL'
    'template outbox' = ''
    'Переделать шаблон маршрутизации' = ''
    'приглашение диетолога в письме' = 'FD-DIET,FD-MAIL'
}
$paths = [ordered]@{
    'Modules/Fasting/Domain/Entities/Tracking/Fasting/FastingOccurrence.cs' = 'FD-FASTING'
    'Modules/Hydration/Presentation/Controllers/HydrationEntriesController.cs' = 'FD-HYDRATION'
    'FoodDiary.JobManager/Services/FastingNotificationJob.cs' = 'FD-FASTING,FD-NOTIFICATIONS'
    'FoodDiary.JobManager/Services/BillingRenewalJob.cs' = 'FD-BILLING'
    'Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs' = 'FD-MEAL'
    'Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs' = 'FD-RECENT'
    'Modules/Dietologist/Application/Commands/CreateRecommendationTemplate/CreateRecommendationTemplateCommand.cs' = 'FD-DIET'
    'FoodDiary.JobManager/Services/AchievementEvaluationOutboxJob.cs' = 'FD-ACHIEVEMENTS'
    'FoodDiary.JobManager/Services/ImageObjectDeletionOutboxJob.cs' = 'FD-IMAGE-CLEANUP'
    'FoodDiary.JobManager/Services/NotificationWebPushOutboxJob.cs' = 'FD-NOTIFICATIONS'
    'Modules/MealPlanning/Application/MealPlans/Commands/AdoptMealPlan/AdoptMealPlanCommand.cs' = 'FD-MEAL'
    'Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommand.cs' = 'FD-CATALOG'
    'FoodDiary.JobManager\Services\EmailOutboxJob.cs' = 'FD-MAIL'
    'Modules/Images/Infrastructure/Persistence/Images/ImageObjectDeletionOutboxProcessor.cs' = 'FD-IMAGE-CLEANUP'
    'Modules/Notifications/Domain/Entities/WebPushSubscription.cs' = 'FD-NOTIFICATIONS'
    'Modules/Images/Application/Commands/ConfirmUpload/ConfirmImageUploadCommandHandler.cs' = 'FD-AI-PHOTO'
}
$failures = [Collections.Generic.List[string]]::new()
foreach ($mode in @('Query', 'ChangedPath')) {
    $examples = if ($mode -eq 'Query') { $cases } else { $paths }
    foreach ($example in $examples.GetEnumerator()) {
        $arguments = @{ $mode = $example.Key }
        $selection = & $matcher @arguments -Format Json | ConvertFrom-Json
        $ids = @($selection.journeys | ForEach-Object id | Sort-Object) -join ','
        if ($ids -ne $example.Value) {
            $failures.Add("$mode '$($example.Key)' expected [$($example.Value)], got [$ids].")
        }
    }
}
if ($failures.Count) { throw ($failures -join [Environment]::NewLine) }
Write-Host "Product journeys passed for $($cases.Count) questions and $($paths.Count) paths."
