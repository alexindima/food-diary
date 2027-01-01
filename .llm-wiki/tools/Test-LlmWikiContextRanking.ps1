[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$manager = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
$contextTool = Join-Path $PSScriptRoot 'Find-LlmWikiContext.ps1'
$null = & $manager build -Format Json
foreach ($moduleName in @('Billing', 'Products', 'Recipes')) {
    $apiContext = & $contextTool -Module $moduleName -ChangeType Api -Limit 8 -Format Json | ConvertFrom-Json
    $moduleTestPrefix = "Modules/$moduleName/tests/"
    if (@($apiContext.tests | Where-Object { $_.path.StartsWith($moduleTestPrefix, [StringComparison]::Ordinal) }).Count -eq 0) {
        throw "$moduleName API context lost focused module tests behind production candidates."
    }
    $productionSearch = & $manager -Action search -Query $moduleName -Module $moduleName -ChangeType Api -Limit 50 -SkipRefresh -Format Json | ConvertFrom-Json
    foreach ($candidate in $apiContext.candidates) {
        $original = @($productionSearch.records | Where-Object path -eq $candidate.path)
        if ($original.Count -ne 1 -or $candidate.score -ne $original[0].score -or
            $candidate.rank -ne $original[0].rank -or $candidate.confidence -cne $original[0].confidence) {
            throw "$moduleName test-context retrieval changed a production candidate's ranking."
        }
    }
}
$context = & $contextTool `
    -Module Recipes `
    -Query 'Recipe nutrition updater' `
    -ScopePath 'Modules/Recipes/Application' `
    -Limit 12 `
    -SkipQueryCache `
    -Format Json | ConvertFrom-Json

$topCandidate = @($context.candidates | Select-Object -First 1)
if ($topCandidate.Count -ne 1 -or $topCandidate[0].path -notmatch 'RecipeNutritionUpdater\.cs$') {
    throw 'SQLite context did not rank RecipeNutritionUpdater first.'
}
if ($context.compiledIndex.source -ne 'sqlite-search' -or -not $context.compiledIndex.fresh -or
    [double]$context.compiledIndex.sqlDurationMs -lt 0 -or [double]$context.compiledIndex.roundTripDurationMs -lt 0) {
    throw "Invalid SQLite context index or timing: $($context.compiledIndex | ConvertTo-Json -Compress)"
}
# Scope is a ranking preference. Related code from another layer can still appear.
foreach ($candidate in $context.candidates) {
    $inScope = $candidate.path -like 'Modules/Recipes/Application/*'
    if ($inScope -ne ($candidate.reasons -contains 'planned scope affinity')) {
        throw "Incorrect scope affinity for $($candidate.path) at rank $($candidate.rank)."
    }
}
$multiScope = & $contextTool -Module Recipes -Query 'Recipe nutrition updater' `
    -ScopePath 'Modules/Recipes/Application','Modules/Recipes/Presentation' -Limit 2 -SkipQueryCache -Format Json | ConvertFrom-Json
foreach ($scope in 'Modules/Recipes/Application', 'Modules/Recipes/Presentation') {
    if (@($multiScope.candidates | Where-Object path -like "$scope/*").Count -ne 1) {
        throw "SQLite context lost a representative of $scope in a two-result window: $($multiScope.candidates.path -join ', ')"
    }
}

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$graphStatus = & $manager status -SkipRefresh -Format Json | ConvertFrom-Json
$normalizationCases = @(
    @{ query = 'запуск голодания на клиенте API'; path = 'FoodDiary.Web.Client/src/app/features/fasting/api/fasting.service.ts' },
    @{ query = 'история веса на клиенте'; path = 'FoodDiary.Web.Client/src/app/features/weight-history/lib/weight-history.facade.ts' },
    @{ query = 'WikiQueryService.GetDevelopmentContextAsync'; path = 'FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs' },
    @{ query = 'ProductOverviewReadItem CaloriesPerBase'; path = 'Modules/Products/Contracts/Models/ProductOverviewReadItem.cs' },
    @{ query = 'Сохранение распознанного блюда в дневник после анализа фото'; path = 'Modules/Meals/Application/Commands/CreateMealFromRecognition/CreateMealFromRecognitionCommandHandler.cs' },
    @{ query = 'Какие поля продукта доступны при подсчёте калорий в блюде, куда попадает модель из каталога?'; path = 'Modules/Meals/Application/Services/MealNutritionCalculator.cs' },
    @{ query = 'Где клиент разбирает JWT и извлекает срок истечения токена?'; path = 'FoodDiary.Web.Client/src/app/services/jwt-decoder.service.ts' },
    @{ query = 'Как клиент выполняет разбор JWT и узнаёт когда токен истекает?'; path = 'FoodDiary.Web.Client/src/app/services/jwt-decoder.service.ts' },
    @{ query = 'Где браузер перезагружается после ошибки восстановления версии приложения?'; path = 'FoodDiary.Web.Client/src/app/shared/service-worker/app-version-recovery.service.ts' },
    @{ query = 'Где браузер восстанавливает версию приложения через перезагрузку?'; path = 'FoodDiary.Web.Client/src/app/shared/service-worker/app-version-recovery.service.ts' },
    @{ query = 'Where does the client parse JWT payload expiration?'; path = 'FoodDiary.Web.Client/src/app/services/jwt-decoder.service.ts' },
    @{ query = 'Check whether a JWT can be used after revoking the session'; path = 'FoodDiary.Web.Api/Extensions/JwtTokenUseValidator.cs'; terms = @('jwt', 'session'); excludedTerms = @('can', 'after') },
    @{ query = 'Почему после правки завтрака список недавно использованных продуктов остался прежним?'; path = 'Modules/RecentItems/Infrastructure/Persistence/RecentItems/PostCommitRecentItemUsageRecorder.cs'; excludedTerms = @('overview') },
    @{ query = 'Что мешает отправить чужую фотографию на распознавание еды?'; path = 'Modules/Ai/Application/Commands/StartFoodRecognition/StartFoodRecognitionCommandHandler.cs'; terms = @('owner', 'access') },
    @{ query = 'Что по расписанию рассылает напоминания об окончании голодания?'; path = 'FoodDiary.JobManager/Services/FastingNotificationJob.cs'; terms = @('scheduled', 'notifications', 'dispatch') },
    @{ query = 'Почему на главном экране и в календаре цикла расходятся цифры по питанию?'; path = 'Modules/Dashboard/Application/Services/DashboardStatisticsReadService.cs'; terms = @('statistics', 'meal', 'read') },
    @{ query = 'Как на главном экране показать календарь цикла?'; excludedTerms = @('statistics', 'meal') },
    @{ query = 'Как результат разбора снимка попадает в дневник в виде нового обеда?'; path = 'Modules/Meals/Application/Commands/CreateMealFromRecognition/CreateMealFromRecognitionCommandHandler.cs'; terms = @('recognition', 'meal') },
    @{ query = 'Серия дней без пропусков у награды и прогресс за неделю не совпадают. Где считают дни с едой?'; path = 'Modules/Meals/Application/Queries/ReadDistinctMealDates/ReadDistinctMealDatesQueryHandler.cs'; terms = @('achievement', 'weekly', 'distinct') },
    @{ query = 'На сводке за сегодня и в календаре женского здоровья разное количество съеденных калорий. Кто отдаёт эти числа?'; path = 'Modules/Dashboard/Application/Services/DashboardStatisticsReadService.cs'; terms = @('cycle', 'dashboard', 'statistics') },
    @{ query = 'При плохой связи одна и та же команда отправилась повторно с тем же ключом. Откуда берут первый ответ?'; path = 'Shared/FoodDiary.Application.Runtime/Common/Behaviors/CommandTransactionBehavior.cs'; terms = @('idempotency', 'replay') },
    @{ query = 'Где проверить актуальность снимка индекса?'; excludedTerms = @('recognition') },
    @{ query = 'Где в клиенте повторно отправляется запрос с ключом?'; excludedTerms = @('replayable', 'idempotency') },
    @{ query = 'task commit'; terms = @('wiki', 'session') },
    @{ query = 'task resume'; terms = @('wiki', 'session') },
    @{ query = 'commit resume'; excludedTerms = @('wiki', 'session') },
    @{ query = 'Где клиент разбирает настройки версии приложения?'; path = $null }
)
foreach ($case in $normalizationCases) {
    $expectedPath = $case['path']
    $nodeResult = & $manager search -Query $case.query -Limit 10 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $case.query, 10, 'Any', '', [string[]]@(), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    if (-not $nodeResult.ready -or -not $readerResult.ready -or
        (@($readerResult.queryTerms) -join "`0") -cne (@($nodeResult.queryTerms) -join "`0") -or
        (@($readerResult.records.path) -join "`0") -cne (@($nodeResult.records.path) -join "`0")) {
        throw "Conversational normalization changed Node/SQLite reader parity: $($case.query)"
    }
    if ($expectedPath -and @($readerResult.records | Where-Object { $_.path -ceq $expectedPath -and $_.rank -le 5 }).Count -ne 1) {
        throw "Conversational normalization lost the implementation owner: $($case.query)"
    }
    if (-not $expectedPath -and @($readerResult.queryTerms | Where-Object { $_ -in @('decode', 'decoder', 'payload') }).Count -gt 0) {
        throw 'Ordinary parsing incorrectly acquired JWT decoding context.'
    }
    if (@($case['terms'] | Where-Object { $_ -and $_ -notin $readerResult.queryTerms }).Count -or
        @($case['excludedTerms'] | Where-Object { $_ -and $_ -in $readerResult.queryTerms }).Count) {
        throw "Contextual term alternatives lost the conjunctive query scope: $($case.query)"
    }
}

$workflowOwners = @('.llm-wiki/tools/Get-LlmWikiAdaptiveWorkflow.ps1', '.llm-wiki/tools/Get-LlmWikiTestPlan.ps1')
$weeklyCalculator = 'Modules/WeeklyCheckIn/Application/Services/WeeklyCheckInCalculator.cs'
$weeklyTests = 'Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyCheckInCalculatorTests.cs'
$authView = 'FoodDiary.Web.Client/src/app/features/auth/components/auth'
$cycleEditor = 'FoodDiary.Web.Client/src/app/features/cycle-tracking/dialogs/cycle-day-editor-dialog/cycle-day-editor-dialog'
$cyclePage = 'FoodDiary.Web.Client/src/app/features/cycle-tracking/pages/cycle-tracking-page'
$statisticsFacade = 'FoodDiary.Web.Client/src/app/features/statistics/lib/statistics.facade.ts'
$statisticsHandler = 'Modules/Statistics/Application/Queries/GetStatisticsSummary/GetStatisticsSummaryQueryHandler.cs'
$ownerCases = @(
    @{ query = 'Telegram intake paused RequestException BrowserSession restoration rejected MailRelay RabbitMQ vhost host_collector'; paths = @(
        'FoodDiary.Telegram.Bot/Operations/DurableTelegramReceiver.cs', 'infra/observability/host_collector.py'
    ); maxRank = 2 },
    @{ query = 'statistics page StatisticsFacade GetStatisticsSummaryQueryHandler'; paths = @($statisticsFacade, $statisticsHandler); maxRank = 2 },
    @{ query = 'GetStatisticsSummaryQueryHandler statistics nutrition trend chart goals previous period dashboard'; paths = @(
        $statisticsFacade, $statisticsHandler
    ); maxRank = 3 },
    @{ query = 'statistics.facade.ts previous period, comparison day buckets, statistics-route-state'; paths = @($statisticsFacade); maxRank = 1 },
    @{ query = 'Найди клиентский запрос экспорта дневника и серверный обработчик этого экспорта.'; paths = @(
        'FoodDiary.Web.Client/src/app/shared/api/export.service.ts',
        'Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs'
    ); maxRank = 2 },
    @{ query = 'CycleDayEditorDialogComponent'; paths = @("$cycleEditor.ts"); maxRank = 1 },
    @{ query = 'Где шаблон «CycleDayEditorDialogComponent»?'; paths = @("$cycleEditor.html"); maxRank = 1 },
    @{ query = 'CycleDayEditorDrawerComponent template'; paths = @("$cycleEditor.html"); maxRank = 1 },
    @{ query = 'CycleTrackingPageComponent openJournal cycle-period-entry cycle-day-editor-dialog fd-ui-dialog'; paths = @(
        "$cyclePage.ts", "$cyclePage.html", "$cycleEditor.ts", "$cycleEditor.html"
    ); maxRank = 4 },
    @{ query = 'render weight history chart in Angular'; paths = @('FoodDiary.Web.Client/src/app/components/shared/measurement-history-chart/measurement-history-chart.ts'); maxRank = 1 },
    @{ query = 'client smoke test'; paths = @('FoodDiary.Web.Client/e2e/client-smoke/client-smoke.spec.ts'); maxRank = 1 },
    @{ query = 'интеграционные тесты маршрутов Angular'; paths = @('FoodDiary.Web.Client/src/app/app.routes.integration.spec.ts'); maxRank = 1 },
    @{ query = 'hydration history tests'; paths = @('FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-history/hydration-history.spec.ts'); maxRank = 2 },
    @{ query = 'история воды на дашборде'; paths = @('FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-history/hydration-history.ts'); maxRank = 1 },
    @{ query = 'где сервис тёмной темы приложения Angular'; paths = @('FoodDiary.Web.Client/src/app/shared/theme/theme.service.ts'); maxRank = 1 },
    @{ query = 'DayNutritionSummaryComponent template styles'; paths = @(
        'FoodDiary.Web.Client/src/app/components/shared/day-nutrition-summary/day-nutrition-summary.html',
        'FoodDiary.Web.Client/src/app/components/shared/day-nutrition-summary/day-nutrition-summary.scss'
    ); maxRank = 2 },
    @{ query = 'day-nutrition-summary.html day-nutrition-summary.scss day-summary-empty.scss nutrition-trend-day.scss'; paths = @(
        'FoodDiary.Web.Client/src/app/components/shared/day-nutrition-summary/day-nutrition-summary.html',
        'FoodDiary.Web.Client/src/app/components/shared/day-nutrition-summary/day-nutrition-summary.scss',
        'FoodDiary.Web.Client/src/app/components/shared/day-nutrition-summary/empty/day-summary-empty.scss',
        'FoodDiary.Web.Client/src/app/components/shared/nutrition-weekly-trend-card/nutrition-trend-day.scss'
    ); maxRank = 4 },
    @{ query = 'HydrationHistoryComponent MeasurementPanelComponent AiPhotoResultComponent consumers'; paths = @(
        'FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-card.html',
        'FoodDiary.Web.Client/src/app/features/dashboard/components/weight-trend-card/weight-trend-card.html',
        'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-input-bar.html'
    ); maxRank = 3 },
    @{ query = 'fd-ui-button consumers dashboard tdee tracking note'; paths = @(
        'FoodDiary.Web.Client/src/app/features/dashboard/components/tdee-insight-card/tdee-tracking-note.html'
    ); maxRank = 1 },
    @{ query = 'дашборд голодание карточка'; paths = @('FoodDiary.Web.Client/src/app/features/dashboard/components/dashboard-fasting-card/dashboard-fasting-card.ts'); maxRank = 2 },
    @{ query = 'Dashboard hydration card'; paths = @('FoodDiary.Web.Client/src/app/features/dashboard/components/hydration-card/hydration-card.ts'); maxRank = 1 },
    # Consumer edges can point at the same path. Template requests need the source itself.
    @{ query = 'где шаблон страницы dashboard'; paths = @('FoodDiary.Web.Client/src/app/features/dashboard/pages/dashboard.html'); maxRank = 2; recordType = 'code' },
    @{ query = 'where is the statistics page template'; paths = @('FoodDiary.Web.Client/src/app/features/statistics/pages/statistics.html'); maxRank = 2; recordType = 'code' },
    @{ query = 'landing preview tour template'; paths = @('FoodDiary.Web.Client/src/app/features/public/components/landing-preview-tour/landing-preview-tour.html'); maxRank = 1 },
    @{ query = 'dashboard meals ai input bar photo recognition'; paths = @('FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-input-bar.html'); maxRank = 1 },
    @{ query = 'панель ввода AI на главной распознать еду'; paths = @('FoodDiary.Web.Client/src/app/components/shared/ai-input-bar/ai-input-bar.html'); maxRank = 1 },
    @{ query = 'настройки недельного анализа'; paths = @('Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisOptions.cs'); maxRank = 1 },
    @{ query = 'опции еженедельного анализа'; paths = @('Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisOptions.cs'); maxRank = 1 },
    @{ query = 'где включается недельный анализ для всех пользователей'; paths = @('Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisOptions.cs'); maxRank = 1 },
    @{ query = 'weekly analysis rollout'; paths = @('Modules/WeeklyCheckIn/Application/Services/WeeklyAnalysisOptions.cs'); maxRank = 1 },
    @{ query = 'lesson detail page angular'; paths = @('FoodDiary.Web.Client/src/app/features/lessons/pages/detail/lesson-detail-page.ts'); maxRank = 1 },
    @{ query = 'Где форма входа по коду из письма и экран авторизации?'; paths = @(
        "$authView/auth.ts", "$authView/auth-email-code-form/auth-email-code-form.ts"
    ); maxRank = 4 },
    @{ query = 'auth-email-code-form.ts auth.ts'; paths = @(
        "$authView/auth.ts", "$authView/auth-email-code-form/auth-email-code-form.ts"
    ); maxRank = 2 },
    @{ query = 'E2E тест входа по коду из письма'; paths = @('FoodDiary.Web.Client/e2e/client-smoke/email-code.spec.ts'); maxRank = 1 },
    @{ query = 'GitHub Actions deploy workflow'; paths = @('.github/workflows/deploy.yml'); maxRank = 1 },
    @{ query = 'Web API Dockerfile Alpine krb5-libs'; paths = @('FoodDiary.Web.Api/Dockerfile'); maxRank = 1 },
    @{ query = 'внешний мониторинг таймауты проверок'; paths = @('infra/observability/external_monitor.py'); maxRank = 1 },
    @{ query = 'MailRelay email delivery transport configuration'; paths = @(
        'Services/MailRelay/FoodDiary.MailRelay.Infrastructure/Services/ConfigurableRelayDeliveryTransport.cs'
    ); maxRank = 3 },
    @{ query = 'DailyAdvices WeeklyCheckIn WeeklyGoals'; paths = @(
        'Modules/DailyAdvices/Application/Queries/GetDailyAdvice/GetDailyAdviceQueryHandler.cs',
        'Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs',
        'Modules/WeeklyGoals/Application/Queries/GetWeeklyGoal/GetWeeklyGoalQueryHandler.cs'
    ); maxRank = 3 },
    @{ query = 'FoodRecognitionJobStore AiQuotaRepository OpenAiFoodService image cleanup'; paths = @(
        'Modules/Ai/Infrastructure/Persistence/FoodRecognitionJobStore.cs',
        'Modules/Ai/Infrastructure/Persistence/AiQuotaRepository.cs',
        'Modules/Ai/Application/Services/OpenAiFoodService.cs'
    ); maxRank = 3 },
    @{ query = 'IFastingOccurrenceWriteRepository StageNotificationProgress GetNotificationPageAsync'; paths = @(
        'Modules/Fasting/Infrastructure/Persistence/FastingOccurrenceRepository.cs'
    ); maxRank = 1 },
    @{ query = 'Где выбирается маршрут разработки Wiki и где собирается план тестов'; paths = $workflowOwners; maxRank = 6 },
    @{ query = 'Какие файлы Wiki выбирают профиль задачи (критическая, визуальная) и команду запуска тестов?'; paths = $workflowOwners; maxRank = 8 },
    @{ query = 'Where does the wiki choose the workflow profile and build the focused test plan?'; paths = $workflowOwners; maxRank = 12 },
    @{ query = 'Где рассчитывается недельная сводка, из каких данных и где её тесты'; paths = @($weeklyCalculator, $weeklyTests); maxRank = 8 }
)
foreach ($case in $ownerCases) {
    $nodeResult = & $manager search -Query $case.query -Limit 12 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $case.query, 12, 'Any', '', [string[]]@(), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    if (-not $nodeResult.ready -or -not $readerResult.ready -or
        (@($readerResult.queryTerms) -join "`0") -cne (@($nodeResult.queryTerms) -join "`0") -or
        (@($readerResult.records.path) -join "`0") -cne (@($nodeResult.records.path) -join "`0")) {
        throw "Wiki owners lost Node/SQLite reader parity: $($case.query)"
    }
    foreach ($path in $case.paths) {
        if (@($readerResult.records | Where-Object { $_.path -ceq $path -and $_.rank -le $case.maxRank }).Count -ne 1) {
            throw "Query did not retrieve '$path' in its first $($case.maxRank) results: $($case.query)"
        }
        if ($case.ContainsKey('recordType')) {
            foreach ($result in @($nodeResult, $readerResult)) {
                if (@($result.records | Where-Object { $_.path -ceq $path -and $_.recordType -ceq $case.recordType }).Count -ne 1) {
                    throw "Expected a $($case.recordType) record for '$path': $($case.query)"
                }
            }
        }
    }
}

$serviceCases = @(
    @{ query = 'frontend service loads and marks notifications'; path = 'FoodDiary.Web.Client/src/app/shared/notifications/notification.service.ts' },
    @{ query = 'FoodDiary.Web.Client/src/app/shared/api/sdk/generated/api/notifications.service.ts'; path = 'FoodDiary.Web.Client/src/app/shared/api/sdk/generated/api/notifications.service.ts' },
    @{ query = 'FoodDiary.Web.Client/projects/fooddiary-admin/src/app/shared/api/sdk/generated/api/admin-users.service.ts'; path = 'FoodDiary.Web.Client/projects/fooddiary-admin/src/app/shared/api/sdk/generated/api/admin-users.service.ts' }
)
foreach ($case in $serviceCases) {
    $nodeResult = & $manager search -Query $case.query -ChangeType Frontend -Limit 10 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $case.query, 10, 'Frontend', '', [string[]]@(), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    if (-not $nodeResult.ready -or -not $readerResult.ready -or
        (@($readerResult.records.path) -join "`0") -cne (@($nodeResult.records.path) -join "`0") -or
        @($readerResult.records)[0].path -cne $case.path) {
        throw "Application service and generated SDK ranking lost its owner or reader parity: $($case.query)"
    }
    foreach ($candidate in @($nodeResult.records) + @($readerResult.records)) {
        if ($candidate.path -like '*/api/sdk/generated/*' -and
            @($candidate.reasons | Where-Object { $_ -like 'structural role frontend-api-service-role*' }).Count -gt 0) {
            throw "Generated SDK received an application-service role boost: $($candidate.path)"
        }
    }
}

$ssrCases = @(
    @{ query = 'Angular SSR server routes and render modes'; expectsServerRoutes = $true },
    @{ query = 'configure prerender routes for a public Angular app'; expectsServerRoutes = $true },
    @{ query = 'Angular client routes and navigation'; expectsServerRoutes = $false },
    @{ query = 'SSR public page title metadata'; expectsServerRoutes = $false },
    @{ query = 'Russian serving pluralization helpers'; expectsServerRoutes = $false }
)
foreach ($case in $ssrCases) {
    $nodeResult = & $manager search -Query $case.query -ChangeType Frontend -Limit 10 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $case.query, 10, 'Frontend', '', [string[]]@(), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    if (-not $nodeResult.ready -or -not $readerResult.ready -or
        (@($readerResult.records.path) -join "`0") -cne (@($nodeResult.records.path) -join "`0")) {
        throw "SSR route ranking lost Node/reader parity: $($case.query)"
    }
    $boosted = @($nodeResult.records | Where-Object { @($_.reasons | Where-Object { $_ -like 'structural role frontend-ssr-route-role*' }).Count -gt 0 })
    if ($case.expectsServerRoutes) {
        if (@($nodeResult.records)[0].path -cne 'FoodDiary.Web.Client/src/app/app.routes.server.ts' -or $boosted.Count -eq 0) {
            throw "SSR route configuration lost its composition owner: $($case.query)"
        }
    } elseif ($boosted.Count -ne 0) {
        throw "An unrelated frontend query received an SSR route boost: $($case.query)"
    }
    foreach ($candidate in $boosted) {
        if ($candidate.path -notlike '*.routes.server.ts' -or $candidate.path -like '*.spec.*') {
            throw "A client route, test or unrelated file received an SSR composition boost: $($candidate.path)"
        }
    }
}

$interfaceCases = @(
    @{ query = 'client interface for cycle factor list'; path = 'FoodDiary.Web.Client/src/app/features/cycle-tracking/pages/cycle-factor-list/cycle-factor-list.ts' },
    @{ query = 'client interface for cycle factor item'; path = 'FoodDiary.Web.Client/src/app/features/cycle-tracking/pages/cycle-factor-item/cycle-factor-item.ts' },
    @{ query = 'cycle factor list html template'; path = 'FoodDiary.Web.Client/src/app/features/cycle-tracking/pages/cycle-factor-list/cycle-factor-list.html' }
)
foreach ($case in $interfaceCases) {
    $nodeResult = & $manager search -Query $case.query -ChangeType Frontend -Limit 10 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $case.query, 10, 'Frontend', '', [string[]]@(), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    if (-not $nodeResult.ready -or -not $readerResult.ready -or
        (@($readerResult.records.path) -join "`0") -cne (@($nodeResult.records.path) -join "`0") -or
        @($nodeResult.records)[0].path -cne $case.path) {
        throw "Frontend interface source or explicit template ranking lost its owner or reader parity: $($case.query)"
    }
}

# The planned file can be a separate anchor or one of the requested sources.
# Keep every explicitly named source ahead of nearby role and overview matches.
$handlerNames = @(
    'ProcessNextFoodRecognitionCommandHandler', 'ListReadyTelegramOperationsQueryHandler',
    'GetDashboardSnapshotQueryHandler', 'SendFastingNotificationsCommandHandler',
    'SendPersonalRemindersCommandHandler', 'BulkCreateRecommendationsCommandHandler', 'UpdateRecipeCommandHandler'
)
$reviewNames = @(
    'GetProductsQueryHandler', 'ReadFavoriteProductOverviewQuery', 'GetAdminDashboardOverviewQueryHandler',
    'GetStatisticsSummaryQueryHandler', 'TelegramOperationWorker', 'GetTdeeInsightQueryHandler',
    'GetNotificationsQueryHandler', 'FoodRecognitionJobStore', 'OutboxMessageClaimer'
)
$handlerScope = 'Modules/Ai/Infrastructure/Persistence/FoodRecognitionJobStore.cs'
foreach ($names in @($handlerNames, $reviewNames)) {
    $handlerQuery = $names -join ' '
    $nodeResult = & $manager search -Query $handlerQuery -ChangeType Database -ChangedPath $handlerScope -Limit 10 -SkipRefresh -Format Json | ConvertFrom-Json
    $readerResult = [LlmWiki.SqliteReader.ContextSearchReader]::Search(
        $repositoryRoot, $handlerQuery, 10, 'Database', '', [string[]]@($handlerScope), [string]$graphStatus.currentChangeSetFingerprint
    ) | ConvertFrom-Json
    foreach ($result in @($nodeResult, $readerResult)) {
        $leader = @($result.records)[0]
        $files = @($result.records | Select-Object -First $names.Count | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_.path) })
        if (-not $result.ready -or $leader.ambiguous -or $leader.confidence -notin @('medium', 'high') -or
            ($files -join ' ') -cne $handlerQuery -or $leader.reasons -cnotcontains 'distinct requested source files') {
            throw "Scoped sources lost order, coverage or confidence: $($files -join ', ') $($leader.ambiguityReason)"
        }
    }
}

Write-Host 'LLM Wiki SQLite context ranking passed: exact identity, scoped handler confidence, focused tests, contextual normalization, SSR composition and generated SDK roles with reader parity.'
