[CmdletBinding()]
param([switch]$PreservedTimestampOnly)

$ErrorActionPreference = 'Stop'
& node --test (Join-Path $PSScriptRoot 'code-graph-dotnet-runtime.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Code graph .NET runtime recovery regression failed.' }
if ($PreservedTimestampOnly -and [string]::IsNullOrWhiteSpace($env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT)) {
    & (Join-Path $PSScriptRoot 'Invoke-LlmWikiReadOnlyTool.ps1') -ToolPath $PSCommandPath -ToolArguments @{ PreservedTimestampOnly = $true } -PrepareCodeGraph
    return
}
if ($PreservedTimestampOnly) {
    $repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
    $manager = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
    $preservedTimeFixture = Join-Path $repositoryRoot 'wiki-graph-preserved-time-smoke.cs'
    if (Test-Path -LiteralPath $preservedTimeFixture) { throw 'Preserved timestamp fixture already exists.' }
    try {
        [IO.File]::WriteAllText($preservedTimeFixture, 'public sealed class InventoryAuditAlpha {}', [Text.UTF8Encoding]::new($false))
        $null = & $manager build -Format Json
        $timestamp = [IO.File]::GetLastWriteTimeUtc($preservedTimeFixture)
        foreach ($name in @('InventoryAuditBravo', 'InventoryAuditDelta')) {
            # Alpha, Bravo and Delta have equal length. The second change is still
            # the same dirty path, not an addition to the porcelain path inventory.
            [IO.File]::WriteAllText($preservedTimeFixture, "public sealed class $name {}", [Text.UTF8Encoding]::new($false))
            [IO.File]::SetLastWriteTimeUtc($preservedTimeFixture, $timestamp)
            $refresh = & $manager build -Format Json | ConvertFrom-Json
            $found = & $manager symbol -Query $name -SkipRefresh -Format Json | ConvertFrom-Json
            $status = & $manager status -SkipRefresh -Format Json | ConvertFrom-Json
            if (-not $status.currentWorkspace.fresh -or
                $status.currentWorkspace.fingerprint -cne $status.currentChangeSetFingerprint -or
                $status.currentWorkspace.head -cne $status.currentChangeSetGitHead -or
                [IO.Path]::GetFullPath($status.currentWorkspace.repositoryRoot) -cne [IO.Path]::GetFullPath($repositoryRoot) -or
                $status.currentWorkspace.changedPathCount -lt 1) {
                throw 'Graph status did not expose the exact verified request-local workspace.'
            }
            if (-not $status.changeSetFresh -or @($found.symbols | Where-Object name -eq $name).Count -ne 1) {
                throw 'Graph claimed freshness without extracting a repeated same-size/same-time dirty edit.'
            }
        }
    } finally {
        Remove-Item -LiteralPath $preservedTimeFixture -Force -ErrorAction SilentlyContinue
        $null = & $manager build -Format Json
    }
    return
}

$phaseTimer = [Diagnostics.Stopwatch]::StartNew()
function Write-CodeGraphRegressionTiming([string]$Phase) {
    Write-Host "Code graph regression '$Phase': $([Math]::Round($phaseTimer.Elapsed.TotalSeconds, 2))s."
    $phaseTimer.Restart()
}
& node --test (Join-Path $PSScriptRoot 'code-graph-performance.test.mjs') (Join-Path $PSScriptRoot 'code-graph-inputs.test.mjs') (Join-Path $PSScriptRoot 'code-graph-candidates.test.mjs') (Join-Path $PSScriptRoot 'code-graph-context-projection.test.mjs') (Join-Path $PSScriptRoot 'code-graph-index-query.test.mjs') (Join-Path $PSScriptRoot 'code-graph-standalone-cache.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Code graph snapshot/process regression tests failed.' }
& node --test (Join-Path $PSScriptRoot 'code-graph-snapshot.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Code graph SQLite snapshot regression tests failed.' }
& node (Join-Path $PSScriptRoot 'Test-LlmWikiRankingPathLayout.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Ranking path layout regression failed.' }
$manager = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
$migrationTool = Join-Path $PSScriptRoot 'Get-LlmWikiCompiledIndexMigration.ps1'
$repositoryRoot = (& git -C $PSScriptRoot rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($repositoryRoot)) { throw 'Unable to resolve the repository root for code-graph regression.' }
$graphToolText = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'code-graph.mjs') -Raw
foreach ($lockSafetyFragment in @('isProcessAlive(owner.pid)', 'process.kill(pid, 0)', 'owner.token === ownerToken')) {
    if (-not $graphToolText.Contains($lockSafetyFragment)) { throw "Code graph live-owner lock safety is missing: $lockSafetyFragment" }
}
foreach ($corruptionSafetyFragment in @('isDatabaseCorruption(error)', 'quarantineCorruptDatabase(databasePath)', 'recoveredFromCorruption: true')) {
    if (-not $graphToolText.Contains($corruptionSafetyFragment)) { throw "Code graph corruption recovery is missing: $corruptionSafetyFragment" }
}
foreach ($compiledIndexSafetyFragment in @('compiled-index-projection-stale', 'compiled_index_schema_version', 'source_ordinal')) {
    if (-not $graphToolText.Contains($compiledIndexSafetyFragment)) { throw "Compiled-index projection safety is missing: $compiledIndexSafetyFragment" }
}
foreach ($queryDocumentSafetyFragment in @('backend-contract-projection-stale', 'frontend-contract-projection-stale', 'sensitive-data-projection-stale', 'task-brief-impact-${category}-projection-stale', 'query_document_schema_version')) {
    if (-not $graphToolText.Contains($queryDocumentSafetyFragment)) { throw "Query-document projection safety is missing: $queryDocumentSafetyFragment" }
}
$recipesBoundary = 'Modules/Recipes/Application'
$flattenedRecipeUpdater = "$recipesBoundary/Services/RecipeNutritionUpdater.cs"
$nestedRecipeUpdater = "$recipesBoundary/Recipes/Services/RecipeNutritionUpdater.cs"
$recipesSourcePrefix = if (Test-Path -LiteralPath (Join-Path $repositoryRoot $flattenedRecipeUpdater) -PathType Leaf) {
    $recipesBoundary
} elseif (Test-Path -LiteralPath (Join-Path $repositoryRoot $nestedRecipeUpdater) -PathType Leaf) {
    "$recipesBoundary/Recipes"
} else {
    throw 'Unable to locate RecipeNutritionUpdater for the code-graph regression.'
}
$russianServerQuery = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('0L/QvtC00LrQu9GO0YfQuNGB0Ywg0YHQtdGA0LLQtdGA0YM='))
Write-CodeGraphRegressionTiming 'process and ranking fixtures'
$build = & $manager build -Format Json | ConvertFrom-Json
& node --test (Join-Path $PSScriptRoot 'code-graph-maintenance-recovery.test.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Incomplete projection recovery regression failed.' }
& (Join-Path $PSScriptRoot 'Test-LlmWikiCodeGraphPathTransport.ps1')
if ([int]$build.files -lt 100 -or [int]$build.symbols -lt 100) { throw 'Code graph build produced an implausibly small repository graph.' }
if ([int]$build.typedEdges -lt 1000) { throw 'Code graph build produced an implausibly small typed relationship graph.' }
if ([string]::IsNullOrWhiteSpace([string]$build.graphDependencyFingerprint) -or
    -not (Test-Path -LiteralPath (Join-Path $repositoryRoot '.artifacts/llm-wiki/code-graph/code-graph.fingerprint') -PathType Leaf)) {
    throw 'Code graph build did not publish its cache dependency fingerprint sidecar.'
}
$compiledSource = Get-Content -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/generated/csharp-symbol-index.json') -Raw | ConvertFrom-Json
$frontendSource = Get-Content -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/generated/frontend-index.json') -Raw | ConvertFrom-Json
$migration = & $migrationTool -Format Json | ConvertFrom-Json
foreach ($indexPath in @('.llm-wiki/generated/repository-catalog.json', '.llm-wiki/generated/csharp-symbol-index.json')) {
    $migrationIndex = @($migration.indexes | Where-Object path -eq $indexPath | Select-Object -First 1)
    if ($migrationIndex.Count -ne 1 -or [string]$migrationIndex[0].queryLayer -ne 'migrated' -or
        [string]$migrationIndex[0].defaultRoute -ne 'sqlite-compiled-index' -or
        [bool]$migrationIndex[0].automaticJsonFallback) {
        throw "Compiled-index migration status is not SQLite-primary without fallback: $indexPath"
    }
}
foreach ($indexPath in @('.llm-wiki/generated/backend-contract-index.json', '.llm-wiki/generated/frontend-contract-index.json')) {
    $migrationIndex = @($migration.indexes | Where-Object path -eq $indexPath | Select-Object -First 1)
    if ($migrationIndex.Count -ne 1 -or [string]$migrationIndex[0].queryLayer -ne 'migrated' -or
        [string]$migrationIndex[0].defaultRoute -ne 'sqlite-query-documents-and-task-brief-impact' -or
        [bool]$migrationIndex[0].automaticJsonFallback) {
        throw "Query-document migration status is not SQLite-primary without fallback: $indexPath"
    }
}
$frontendMigration = @($migration.indexes | Where-Object path -eq '.llm-wiki/generated/frontend-index.json' | Select-Object -First 1)
if ($frontendMigration.Count -ne 1 -or [string]$frontendMigration[0].queryLayer -ne 'migrated' -or
    [string]$frontendMigration[0].defaultRoute -ne 'sqlite-context-diff-task-brief-trace-and-impact-simulation' -or
    [bool]$frontendMigration[0].automaticJsonFallback) {
    throw 'Frontend-index migration status is not fully SQLite-primary without fallback.'
}
foreach ($indexPath in @('.llm-wiki/generated/quality-index.json', '.llm-wiki/generated/sensitive-data-index.json', '.llm-wiki/generated/domain-data-index.json')) {
    $migrationIndex = @($migration.indexes | Where-Object path -eq $indexPath | Select-Object -First 1)
    $expectedRoute = if ($indexPath -eq '.llm-wiki/generated/sensitive-data-index.json') {
        'sqlite-sensitive-data-and-task-brief-impact'
    } elseif ($indexPath -eq '.llm-wiki/generated/domain-data-index.json') {
        'in-process-sqlite-domain-data-and-task-brief-impact'
    } else {
        'sqlite-query-documents-and-task-brief-impact'
    }
    if ($migrationIndex.Count -ne 1 -or [string]$migrationIndex[0].queryLayer -ne 'migrated' -or
        [string]$migrationIndex[0].defaultRoute -ne $expectedRoute -or
        [bool]$migrationIndex[0].automaticJsonFallback) {
        throw "Standalone and task-brief migration status is not SQLite-primary without fallback: $indexPath"
    }
}
foreach ($indexPath in @(
    '.llm-wiki/generated/runtime-topology.json'
    '.llm-wiki/generated/architecture-health-index.json'
)) {
    $migrationIndex = @($migration.indexes | Where-Object path -eq $indexPath | Select-Object -First 1)
    if ($migrationIndex.Count -ne 1 -or [string]$migrationIndex[0].queryLayer -ne 'migrated' -or
        [string]$migrationIndex[0].defaultRoute -notmatch '^in-process-sqlite-' -or
        [bool]$migrationIndex[0].automaticJsonFallback) {
        throw "Standalone query route is not reported as SQLite-primary without fallback: $indexPath"
    }
}
if ([int]$migration.migratedQueryLayerCount -ne 11 -or [int]$migration.partialQueryLayerCount -ne 0) {
    throw "Compiled-index migration totals are inaccurate: migrated=$($migration.migratedQueryLayerCount), partial=$($migration.partialQueryLayerCount)."
}
$compiledCounts = @{}
if (@($build.compiledIndexes.standaloneIndexes).Count -ne 12) { throw 'Standalone SQLite projection does not cover all twelve index commands.' }
if (@($migration.indexes | Where-Object { $_.retainedAs -ne 'projection-source-and-git-review-artifact' }).Count -gt 0) { throw 'Migration report still advertises JSON query baselines.' }
foreach ($record in @($build.compiledIndexes.records)) { $compiledCounts["$($record.indexName)/$($record.recordKind)"] = [int]$record.count }
if (@($build.compiledIndexes.indexes).Count -ne 3 -or
    [int]$compiledCounts['csharp-symbols/symbol'] -ne @($compiledSource.symbols).Count -or
    [int]$compiledCounts['csharp-symbols/dependency-injection'] -ne @($compiledSource.dependencyInjectionRegistrations).Count -or
    [int]$compiledCounts['csharp-symbols/interface-implementation'] -ne @($compiledSource.interfaceImplementations).Count -or
    [int]$compiledCounts['frontend/feature'] -ne @($frontendSource.features).Count -or
    [int]$compiledCounts['frontend/symbol'] -ne @($frontendSource.symbols).Count -or
    [int]$compiledCounts['frontend/route'] -ne @($frontendSource.routes).Count -or
    [int]$compiledCounts['frontend/localization'] -ne @($frontendSource.localization).Count) {
    throw 'Code graph build did not publish the catalog, C# symbol, and frontend compiled-index projections.'
}
$taskBriefImpactPath = 'Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs'
$taskBriefImpact = & $manager task-brief-impact -ChangedPath $taskBriefImpactPath -SkipRefresh -Format Json | ConvertFrom-Json
$sensitiveSource = Get-Content -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/generated/sensitive-data-index.json') -Raw | ConvertFrom-Json
$expectedSensitiveFields = @($sensitiveSource.fields | Where-Object path -eq $taskBriefImpactPath).Count
if (-not $taskBriefImpact.ready -or
    [string]$taskBriefImpact.source -ne 'sqlite-task-brief-impact' -or
    @($taskBriefImpact.sourceHashes.PSObject.Properties).Count -ne 7 -or
    [int64]$taskBriefImpact.sourceBytesMaterialized -ge [int64]$taskBriefImpact.sourceBytesVerified -or
    @($taskBriefImpact.groups.sensitiveData.fields).Count -ne $expectedSensitiveFields) {
    throw 'SQLite task-brief impact projection is stale, lossy, or did not reduce its materialized payload.'
}
$warm = & $manager build -Format Json | ConvertFrom-Json
if ([int]$warm.updated -ne 0 -or [int]$warm.scanned -ne 0) { throw 'Unchanged code graph build was not incremental.' }
if ([int]$warm.compiledIndexes.refreshed -ne 0) { throw 'Unchanged compiled-index projection was not incremental.' }
if ([int]$warm.contextSearch.documents -lt 1000) { throw 'Code graph FTS projection contains too few repository documents.' }
Write-CodeGraphRegressionTiming 'build, projections and incremental no-op'
& (Join-Path $PSScriptRoot 'Invoke-LlmWikiReadOnlyTool.ps1') -ToolPath $PSCommandPath -ToolArguments @{ PreservedTimestampOnly = $true } -PrepareCodeGraph
$fts = & $manager search -Query 'Recipe nutrition updater' -Limit 20 -SkipRefresh -Format Json | ConvertFrom-Json
if (-not $fts.ready -or
    @($fts.records | Where-Object path -eq "$recipesSourcePrefix/Services/RecipeNutritionUpdater.cs").Count -ne 1 -or
    [string]::IsNullOrWhiteSpace([string]$fts.rankingSummary.confidence) -or
    $null -eq $fts.rankingSummary.PSObject.Properties['topScoreMargin']) {
    throw 'SQLite FTS context search did not locate RecipeNutritionUpdater.'
}
# The unchanged graph is shared by these independent ranking assertions. Keep
# the single-command transport above and evaluate the remainder in one existing
# read-only search batch, retaining every query, limit and expectation.
$rankingRequests = @(
    @{ query='Recipe nutrition updater'; limit=20; changeType='Any' }
    @{ query='заглушка notification pusher которая ничего не отправляет'; limit=5; changeType='Backend' }
    @{ query='weekly check-in command handler'; limit=1; changeType='Any' }
    @{ query='weekly check-in command handler'; limit=5; changeType='Any' }
    @{ query='primary constructor backing field'; limit=10; changeType='Any' }
    @{ query='MCP PowerShell command stage telemetry'; limit=10; changeType='Any' }
    @{ query='Mail inbox SMTP rate limiter'; limit=10; changeType='Any' }
    @{ query='weight history measurements'; limit=10; changeType='Any' }
    @{ query='render weight history chart'; limit=10; changeType='Any' }
    @{ query='periodic cleanup fasting telemetry registration'; limit=10; changeType='Any' }
    @{ query='регистрация resource renderer для уведомлений в JobManager'; limit=10; changeType='Any' }
    @{ query=$russianServerQuery; limit=10; changeType='Any' }
    @{ query='OpenFoodFacts barcode lookup query handler'; limit=10; changeType='Backend' }
    @{ query='create meal command'; limit=10; changeType='Backend' }
    @{ query='dashboard query'; limit=10; changeType='Backend' }
    @{ query='Telegram notification sender'; limit=10; changeType='Backend' }
)
$rankingInputDirectory = Join-Path $repositoryRoot '.artifacts/llm-wiki/graph-regression-inputs'
$null = [IO.Directory]::CreateDirectory($rankingInputDirectory)
$rankingInput = Join-Path $rankingInputDirectory "$([guid]::NewGuid().ToString('N')).json"
try {
    [IO.File]::WriteAllText($rankingInput, (ConvertTo-Json -InputObject $rankingRequests -Depth 4 -Compress), [Text.UTF8Encoding]::new($false))
    $batch = & $manager search-batch -InputPath $rankingInput -SkipRefresh -Format Json | ConvertFrom-Json
    if ($batch.requestCount -ne $rankingRequests.Count -or @($batch.results).Count -ne $rankingRequests.Count) { throw 'Ranking batch lost a regression case.' }
} finally { [IO.File]::Delete($rankingInput) }
$rankingResults = @{}
for ($index = 0; $index -lt $rankingRequests.Count; $index++) {
    $request = $rankingRequests[$index]
    $rankingResults["$($request.query)|$($request.limit)|$($request.changeType)"] = $batch.results[$index]
}
function Get-RegressionSearch([string]$Query, [int]$Limit = 10, [string]$ChangeType = 'Any') {
    $key = "$Query|$Limit|$ChangeType"
    if (-not $rankingResults.ContainsKey($key)) { throw "Unregistered ranking assertion: $key" }
    return $rankingResults[$key]
}
$singleSearch = $fts | Select-Object * -ExcludeProperty durationMs | ConvertTo-Json -Depth 20 -Compress
$batchSearch = Get-RegressionSearch 'Recipe nutrition updater' -Limit 20 | Select-Object * -ExcludeProperty durationMs | ConvertTo-Json -Depth 20 -Compress
if ($singleSearch -cne $batchSearch) { throw 'Complete single/batch search parity failed beyond volatile timing.' }
$ambiguousSearch = Get-RegressionSearch 'заглушка notification pusher которая ничего не отправляет' -ChangeType Backend -Limit 5
if (-not $ambiguousSearch.rankingSummary.ambiguous -or
    $ambiguousSearch.rankingSummary.confidence -ne 'low' -or
    $ambiguousSearch.rankingSummary.sameNameCandidateCount -ne 2 -or
    $ambiguousSearch.rankingSummary.ambiguityReason -ne 'top-score-margin' -or
    @($ambiguousSearch.records | Where-Object { $_.sameNameCandidateCount -eq 2 }).Count -ne 2) {
    throw 'SQLite FTS context search did not expose close-score ambiguity and same-name collision diagnostics.'
}
$limitOneSearch = Get-RegressionSearch 'weekly check-in command handler' -Limit 1
$limitFiveSearch = Get-RegressionSearch 'weekly check-in command handler' -Limit 5
if ($limitOneSearch.records[0].path -ne $limitFiveSearch.records[0].path -or
    $limitOneSearch.rankingSummary.confidence -ne $limitFiveSearch.rankingSummary.confidence -or
    $limitOneSearch.rankingSummary.ambiguous -ne $limitFiveSearch.rankingSummary.ambiguous -or
    $limitOneSearch.rankingSummary.topScoreMargin -ne $limitFiveSearch.rankingSummary.topScoreMargin) {
    throw 'Context confidence and ambiguity changed when only the visible result limit changed.'
}
$prototypeTermSearch = Get-RegressionSearch 'primary constructor backing field'
if (-not $prototypeTermSearch.ready) {
    throw 'SQLite FTS context search did not safely handle a query term inherited by Object.prototype.'
}
$compiledContext = & $manager compiled-context -Query 'Recipe nutrition updater' -Module Recipes -ChangedPath $recipesBoundary -SkipRefresh -Format Json | ConvertFrom-Json
if (-not $compiledContext.ready -or
    [string]$compiledContext.source -ne 'sqlite-compiled-index' -or
    @($compiledContext.symbols).Count -eq 0 -or
    [int]$compiledContext.returnedRecords -ge [int]$compiledContext.scannedRecords) {
    throw 'SQLite compiled-index context query is not ready or did not reduce its candidate payload.'
}
foreach ($searchCase in @(
    @{ Query = 'MCP PowerShell command stage telemetry'; ExpectedPath = 'FoodDiary.Development.Mcp/Wiki/PowerShellWikiCommandExecutor.cs' }
    @{ Query = 'Mail inbox SMTP rate limiter'; ExpectedPath = 'Services/MailInbox/FoodDiary.MailInbox.Infrastructure/Services/MailInboxMailboxFilter.cs' }
    @{ Query = 'weight history measurements'; ExpectedPath = 'FoodDiary.Web.Client/src/app/features/weight-history/lib/weight-history.facade.ts' }
    @{ Query = 'render weight history chart'; ExpectedPath = 'FoodDiary.Web.Client/src/app/components/shared/measurement-history-chart/measurement-history-chart.ts' }
    @{ Query = 'periodic cleanup fasting telemetry registration'; ExpectedPath = 'FoodDiary.JobManager/Services/FastingTelemetryCleanupJob.cs' }
    @{ Query = 'регистрация resource renderer для уведомлений в JobManager'; ExpectedPath = 'Modules/Notifications/Infrastructure/ModuleRegistration.cs' }
    @{ Query = $russianServerQuery; ExpectedPath = 'AGENTS.md' }
)) {
    $searchResult = Get-RegressionSearch $searchCase.Query
    if ($searchCase.ExpectedPath -notin @($searchResult.records.path)) {
        throw "SQLite FTS context search did not locate '$($searchCase.ExpectedPath)' for '$($searchCase.Query)'."
    }
}
$notificationRegistrationSearch = Get-RegressionSearch 'регистрация resource renderer для уведомлений в JobManager'
$notificationRegistration = @($notificationRegistrationSearch.records | Where-Object path -eq 'Modules/Notifications/Infrastructure/ModuleRegistration.cs')
if ($notificationRegistration.Count -ne 1 -or $notificationRegistration[0].module -ne 'Notifications') {
    throw 'Context search did not preserve the Notifications module identity for its infrastructure registration.'
}
$symbol = & $manager symbol -Query RecipeNutritionUpdater -Format Json | ConvertFrom-Json
if (@($symbol.symbols | Where-Object path -eq "$recipesSourcePrefix/Services/RecipeNutritionUpdater.cs").Count -ne 1) {
    throw 'Code graph symbol query did not locate RecipeNutritionUpdater.'
}
# The symbol call above retains coverage of automatic refresh. The explicit
# builds already verified freshness and no-op behavior; these read-only queries
# share those unchanged inputs and need no additional full repository refresh.
$consumers = & $manager consumers -Query IRecipeOverviewReadService -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
foreach ($requiredConsumer in @(
    "$recipesSourcePrefix/Queries/GetRecipeById/GetRecipeByIdQueryHandler.cs"
    'FoodDiary.ReadModel.Composition/Recipes/RecipeOverviewReadService.cs'
)) {
    if ($requiredConsumer -notin @($consumers.consumers.path)) { throw "Code graph omitted expected consumer: $requiredConsumer" }
}
$impact = & $manager impact -ChangedPath $recipesBoundary -Limit 500 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($impact.paths).Count -lt 20 -or @($impact.references).Count -eq 0 -or @($impact.consumers).Count -eq 0) {
    throw 'Code graph module impact did not expose the expected Recipes boundary.'
}
$consumerTool = Join-Path $PSScriptRoot 'Get-LlmWikiContractConsumers.ps1'
$scanConsumers = & $consumerTool -Contract IRecipeOverviewReadService -Format Json | ConvertFrom-Json
$graphConsumers = & $consumerTool -Contract IRecipeOverviewReadService -Fast -Format Json | ConvertFrom-Json
if (@(Compare-Object @($scanConsumers.consumers.path) @($graphConsumers.consumers.path)).Count -ne 0 -or
    $graphConsumers.declarationPath -ne $scanConsumers.declarationPath) {
    throw 'Graph-prefiltered contract consumers differ from the authoritative repository scan.'
}
if (@($consumers.consumers | Where-Object {
    $_.path -eq 'FoodDiary.Analyzers/CompositePageSnapshotAnalyzer.cs' -and
    $_.relationKind -eq 'qualified-name-literal' -and
    $_.symbol -ceq 'FoodDiary.Modules.Recipes.Contracts.Common.IRecipeOverviewReadService'
}).Count -ne 1) {
    throw 'Code graph omitted the recipe contract metadata lookup or lost its qualified literal provenance.'
}
$coverage = & $manager coverage -SkipRefresh -Format Json | ConvertFrom-Json
$powerShellCoverage = @($coverage.languages | Where-Object language -eq 'powershell')
if ($powerShellCoverage.Count -ne 1 -or [int]$powerShellCoverage[0].files -lt 100) {
    throw 'Code graph coverage omitted the repository PowerShell tool surface.'
}
foreach ($requiredKind in @('di-service','mediator-handler','method-call','type-construction','type-inheritance','project-reference','http-client','template-component','test-ownership','configuration-key','migration-table')) {
    if ($requiredKind -notin @($coverage.relationKinds.kind)) { throw "Code graph coverage omitted typed relationship kind '$requiredKind'." }
}
foreach ($shadow in @($coverage.legacySymbolCoverage)) {
    if ([int]$shadow.missing -ne 0) { throw "Graph shadow coverage is incomplete for $($shadow.index): $($shadow.missing) symbol(s) missing." }
}
$recipeRelations = & $manager relations -ChangedPath $recipesBoundary -RelationKind mediator-handler -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($recipeRelations.relations | Where-Object { $_.target -eq 'CreateRecipeCommand' -and $_.path -match 'CreateRecipeCommandHandler.cs$' }).Count -ne 1) {
    throw 'Typed graph did not preserve mediator handler provenance for CreateRecipeCommand.'
}
$initialMigrationPath = 'FoodDiary.Infrastructure/Migrations/20261017130323_InitialBaseline.cs'
$migrationRelations = & $manager relations -ChangedPath $initialMigrationPath -RelationKind migration-table -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($migrationRelations.relations | Where-Object {
    $_.path -eq $initialMigrationPath -and $_.target -eq 'AchievementDefinitions' -and
    $_.evidence -match 'migrationBuilder\.CreateTable'
}).Count -ne 1) { throw 'Typed graph did not preserve baseline migration table creation provenance.' }
$namespaceTrace = & $manager trace -Query 'FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers' -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($namespaceTrace.consumers | Where-Object { $_.relationKind -eq 'namespace-filter' -and $_.path -match 'ControllerConventionsTests.cs$' }).Count -eq 0 -or
    @($namespaceTrace.namespaceFilters | Where-Object { [int]$_.matchedDeclarations -gt 0 }).Count -eq 0) {
    throw 'Code graph did not connect a namespace convention literal to matching production declarations.'
}
$graphTestPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ProposedPath $recipesBoundary -Limit 100 -Format Json | ConvertFrom-Json
& (Join-Path $PSScriptRoot 'Test-LlmWikiGraphTestPlan.ps1') -SkipRefresh
if (@($graphTestPlan.recommended | Where-Object { $_ -match 'RecipesFeatureTests\.cs$' }).Count -ne 1 -or
    @($graphTestPlan.required | Where-Object { $_ -match 'RecipesFeatureTests\.cs$' }).Count -ne 0) {
    throw 'Graph-only test plan did not classify a transitive Recipes test consumer as recommended.'
}
$cyclePredictionImpact = & $manager impact -ChangedPath 'Modules/Cycles/Application/Services/CyclePredictionService.cs' -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($cyclePredictionImpact.consumers | Where-Object { $_.language -ne 'csharp' }).Count -gt 0 -or
    @($cyclePredictionImpact.references | Where-Object { $_.declarationPath -match '^FoodDiary\.Web\.Client/' }).Count -gt 0) {
    throw 'C# cycle prediction impact retained an unexplained cross-language token link.'
}
$measurementPaths = @(
    'FoodDiary.Web.Client/src/app/features/weight-history'
    'FoodDiary.Web.Client/src/app/features/waist-history'
    'FoodDiary.Web.Client/src/app/shared/measurements'
)
$measurementTestPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ProposedPath $measurementPaths -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
$measurementSpecs = @(Get-ChildItem -LiteralPath @($measurementPaths | ForEach-Object { Join-Path $repositoryRoot $_ }) -Recurse -File | Where-Object Name -match '\.spec\.ts$')
if ($measurementSpecs.Count -lt 20 -or @($measurementTestPlan.required | Where-Object { $_ -match '/(?:weight-history|waist-history|shared/measurements)/.+\.spec\.ts$' }).Count -ne $measurementSpecs.Count) {
    throw 'Graph-only test plan did not prioritize every spec under the planned frontend directories.'
}
$nodeTestPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ProposedPath '.llm-wiki/tools/code-graph-query-terms.mjs' -Limit 100 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($nodeTestPlan.recommended) -notcontains '.llm-wiki/tools/code-graph-performance.test.mjs') {
    throw 'Graph test-plan did not recognize an imported Node ESM test consumer.'
}
$broadFrontendPlan = & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') -ProposedPath 'FoodDiary.Web.Client/src/app/features' -Limit 20 -SkipRefresh -Format Json | ConvertFrom-Json
if (@($broadFrontendPlan.scopeTooBroad).Count -ne 1 -or $broadFrontendPlan.confidence -ne 'low') {
    throw 'Graph-only test plan did not diagnose an overly broad frontend scope.'
}
$auditRankingCases = @(
    @{ Query = 'OpenFoodFacts barcode lookup query handler'; ChangeType = 'Backend'; ExpectedPrefix = 'Modules/OpenFoodFacts/Application/'; ExpectedPattern = '' }
    @{ Query = 'create meal command'; ChangeType = 'Backend'; ExpectedPrefix = 'Modules/Meals/Application/'; ExpectedPattern = '' }
    @{ Query = 'dashboard query'; ChangeType = 'Backend'; ExpectedPrefix = 'Modules/Dashboard/Application/'; ExpectedPattern = '' }
    @{ Query = 'Telegram notification sender'; ChangeType = 'Backend'; ExpectedPrefix = ''; ExpectedPattern = '^(?:FoodDiary\.Telegram\.Bot|Modules/Notifications/(?:Application|Infrastructure)|FoodDiary\.Integrations)/' }
)
foreach ($case in $auditRankingCases) {
    $ranking = Get-RegressionSearch $case.Query -ChangeType $case.ChangeType
    $topPath = [string]@($ranking.records)[0].path
    $matches = if ($case.ExpectedPrefix) { $topPath.StartsWith($case.ExpectedPrefix, [StringComparison]::Ordinal) } else { $topPath -match $case.ExpectedPattern }
    if (-not $matches) { throw "Audit ranking regression for '$($case.Query)': top path was '$topPath'." }
}
Write-CodeGraphRegressionTiming 'search, graph queries and test plans'
$graphArtifactDirectory = Join-Path $repositoryRoot '.artifacts/llm-wiki/code-graph'
$corruptDatabaseName = "corruption-recovery-$([Guid]::NewGuid().ToString('N')).sqlite"
$corruptDatabasePath = Join-Path $graphArtifactDirectory $corruptDatabaseName
$corruptFingerprintPath = "$corruptDatabasePath.fingerprint"
$dependencyFixturePath = Join-Path $graphArtifactDirectory "missing-typescript-$([Guid]::NewGuid().ToString('N'))"
$originalReadOnlySourceRoot = $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT
try {
    $fixtureFrontendPath = Join-Path $dependencyFixturePath 'FoodDiary.Web.Client'
    New-Item -ItemType Directory -Path $fixtureFrontendPath -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $fixtureFrontendPath 'package.json'), '{"private":true}', [Text.UTF8Encoding]::new($false))
    $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $dependencyFixturePath
    [IO.File]::WriteAllText($corruptDatabasePath, 'this is not a SQLite database', [Text.Encoding]::UTF8)
    $recoveredBuild = & node (Join-Path $PSScriptRoot 'code-graph.mjs') build "--database=$corruptDatabasePath" '--skip-typescript=true' | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Code graph build did not recover a corrupt derived database.' }
    if (-not $recoveredBuild.recoveredFromCorruption -or @($recoveredBuild.quarantinedPaths).Count -ne 1) {
        throw 'Code graph build did not report the quarantined corrupt database.'
    }
    if (-not (Test-Path -LiteralPath $corruptDatabasePath -PathType Leaf) -or
        -not (Test-Path -LiteralPath $corruptFingerprintPath -PathType Leaf) -or
        [int]$recoveredBuild.files -lt 100) {
        throw 'Code graph corruption recovery did not publish a rebuilt graph and isolated dependency fingerprint.'
    }
    $backendOnlyStatus = & node (Join-Path $PSScriptRoot 'code-graph.mjs') status "--database=$corruptDatabasePath" | ConvertFrom-Json
    if ([bool]$backendOnlyStatus.typescriptProjectionComplete -or @($backendOnlyStatus.queryCategories).Count -lt 7) {
        throw 'Backend-only cold bootstrap did not publish query documents with an explicitly incomplete TypeScript projection.'
    }
    $fullBuildFailure = @(& node (Join-Path $PSScriptRoot 'code-graph.mjs') build "--database=$corruptDatabasePath" 2>&1 | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -eq 0 -or ($fullBuildFailure -join "`n") -notmatch 'TypeScript extraction prerequisite is missing') {
        throw 'A full graph build without frontend dependencies did not fail fast with the recovery instruction.'
    }
    # The checked negative probe must not leak its native exit code to callers.
    $global:LASTEXITCODE = 0
} finally {
    $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $originalReadOnlySourceRoot
    $cleanupPaths = @(
        $corruptDatabasePath
        "$corruptDatabasePath-wal"
        "$corruptDatabasePath-shm"
        $corruptFingerprintPath
    ) + @(Get-ChildItem -LiteralPath $graphArtifactDirectory -Filter "$corruptDatabaseName.corrupt-*" -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)
    foreach ($cleanupPath in @($cleanupPaths | Sort-Object -Unique)) {
        $resolvedCleanupPath = [IO.Path]::GetFullPath($cleanupPath)
        if (-not [string]::Equals([IO.Path]::GetDirectoryName($resolvedCleanupPath), $graphArtifactDirectory, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing to clean a corruption-test artifact outside the graph directory: $resolvedCleanupPath"
        }
        Remove-Item -LiteralPath $resolvedCleanupPath -Force -ErrorAction SilentlyContinue
    }
    $resolvedFixturePath = [IO.Path]::GetFullPath($dependencyFixturePath)
    if (-not [string]::Equals([IO.Path]::GetDirectoryName($resolvedFixturePath), $graphArtifactDirectory, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to clean a dependency fixture outside the graph directory: $resolvedFixturePath"
    }
    Remove-Item -LiteralPath $resolvedFixturePath -Recurse -Force -ErrorAction SilentlyContinue
}
Write-CodeGraphRegressionTiming 'corruption recovery and missing dependencies'
Write-Host "LLM Wiki code graph regression passed: $($warm.files) files, $($warm.symbols) symbols, incremental no-op and Recipes queries are valid."
