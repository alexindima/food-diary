[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$manager = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
$briefTool = Join-Path $PSScriptRoot 'Get-LlmWikiTaskBrief.ps1'
$null = & $manager -Action build -Format Json

# MCP prepares the compact brief and its plan separately. Each projection
# must retain the same evidence as the standalone diff, including array shape.
$diffTool = Join-Path $PSScriptRoot 'Get-LlmWikiDiffContext.ps1'
$testProject = 'Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests'
$diffArgs = @{
    ChangedPath = @(
        '.llm-wiki/tools/Get-LlmWikiTaskBrief.ps1'
        'Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs'
        "$testProject/MealNutritionServiceTests.cs"
    )
    Format = 'Json'
}
$fullDiff = & $diffTool @diffArgs | ConvertFrom-Json
if (-not $fullDiff.focusedTests.Count -or
    "dotnet test $testProject/FoodDiary.Modules.Meals.Application.Tests.csproj" -notin $fullDiff.recommendedChecks -or
    '.llm-wiki/workflows/task-brief.md' -notin $fullDiff.wikiPages.path) {
    throw 'The planning fixture must exercise focused tests, project checks and Wiki source links.'
}
$projections = @{
    Brief = @('changedPaths', 'scopes', 'modules', 'wikiPages', 'generatedActions', 'warnings')
    TestPlan = @('changedPaths', 'scopes', 'modules', 'focusedTests', 'recommendedChecks')
}
foreach ($name in $projections.Keys) {
    $partial = & $diffTool @diffArgs -Projection $name | ConvertFrom-Json
    $empty = & $diffTool -ChangedPath @() -Format Json -Projection $name | ConvertFrom-Json
    foreach ($result in $partial, $empty) {
        if (Compare-Object $projections[$name] @($result.PSObject.Properties.Name)) {
            throw "$name diff returned unexpected fields."
        }
    }
    foreach ($field in $projections[$name]) {
        $expected = ConvertTo-Json -InputObject $fullDiff.$field -Depth 10 -Compress
        if ((ConvertTo-Json -InputObject $partial.$field -Depth 10 -Compress) -cne $expected) {
            throw "$name diff changed $field."
        }
    }
}

# Compare against the standalone reads on the actual product scope. Duplicates,
# generated indexes and review metadata must not leak into the impact query.
$mixedPaths = $diffArgs.ChangedPath + @(
    $diffArgs.ChangedPath[1].Replace('/', '\')
    '.llm-wiki/generated/quality-index.json'
    '.llm-wiki/reviews/source-impact-reviews.json'
)
$shared = $null
$combinedDiff = & $diffTool -ChangedPath $mixedPaths -Projection Brief -Format Json -TaskBriefImpactOut ([ref]$shared) | ConvertFrom-Json
if ($null -eq $shared -or -not $shared.result.ready -or
    ($combinedDiff.changedPaths -join '|') -cne ($fullDiff.changedPaths -join '|') -or
    (Compare-Object $projections.Brief @($combinedDiff.PSObject.Properties.Name))) {
    throw 'The combined brief must keep the filtered scope and unchanged diff contract.'
}
$standalone = & $manager -Action task-brief-impact -ChangedPath $fullDiff.changedPaths -SkipRefresh -Format Json | ConvertFrom-Json
foreach ($result in $shared.result, $standalone) { $result.PSObject.Properties.Remove('durationMs') }
if (($shared.result | ConvertTo-Json -Depth 30 -Compress) -cne ($standalone | ConvertTo-Json -Depth 30 -Compress)) {
    throw 'The combined brief changed the impact groups, scope or source diagnostics.'
}
$null = & $diffTool -ChangedPath @() -Projection Brief -Format Json -TaskBriefImpactOut ([ref]$shared)
if ($null -ne $shared) { throw 'An empty diff retained impact from an earlier request.' }

# Packet refresh supplies an already resolved diff. Inferring a fresh scope
# from its Wiki objective used to cap the same six risk points at four.
$refreshPath = '.llm-wiki/tools/Get-LlmWikiTaskBrief.ps1'
$refreshArgs = @{
    Intent = 'Review Wiki tooling'
    Format = 'Json'
    DiffInput = [pscustomobject]@{ changedPaths = @($refreshPath); scopes = @('Wiki'); warnings = @(); wikiPages = @(); generatedActions = @() }
    PolicyInput = [pscustomobject]@{ matchedRules = @([pscustomobject]@{ id = 'dependency-npm' }); violations = @('fixture'); requiredChecks = @(); reviewObligations = @() }
    OwnershipInput = [pscustomobject]@{ directModules = @(); downstreamModules = @(); ownershipGuides = @() }
    RolloutInput = [pscustomobject]@{ flags = @{} }
    DecisionInput = [pscustomobject]@{}
    SkipTestPlan = $true
}
$implicitRefresh = & $briefTool @refreshArgs | ConvertFrom-Json
$explicitRefresh = & $briefTool @refreshArgs -ChangedPath $refreshPath | ConvertFrom-Json
if ($implicitRefresh.analysis.mode -ne 'git-diff' -or @($implicitRefresh.analysis.inferredPaths).Count -gt 0 -or
    $implicitRefresh.risk.score -lt 6 -or $implicitRefresh.risk.score -ne $explicitRefresh.risk.score -or
    $implicitRefresh.risk.calibration -ne $explicitRefresh.risk.calibration) {
    throw 'Implicit and explicit task refresh disagree about the same resolved Git diff.'
}

$immutableHead = (& git -C $PSScriptRoot rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $immutableHead -notmatch '^[a-f0-9]{40}$') { throw 'Unable to pin HEAD for the historical brief fixture.' }
$revisionArguments = @{
    BaseRef = 'HEAD'
    HeadRef = $immutableHead
    Intent = 'Fix task-owned WebMCP Chrome profile and admin build configuration'
    Compact = $true
    SkipTestPlan = $true
    SkipQueryCache = $true
    Format = 'Json'
}
$emptyRevisionBrief = & $briefTool @revisionArguments | ConvertFrom-Json
if ($emptyRevisionBrief.analysis.mode -ne 'unscoped' -or @($emptyRevisionBrief.change.paths).Count -gt 0 -or
    @($emptyRevisionBrief.analysis.inferredPaths).Count -gt 0) {
    throw 'An explicit immutable revision diff was replaced with intent-inferred or working-tree paths.'
}
$explicitPath = 'scripts/ai/task-runtime.test.mjs'
$explicitRevisionBrief = & $briefTool @revisionArguments -ProposedPath $explicitPath | ConvertFrom-Json
if ($explicitRevisionBrief.analysis.mode -ne 'planned-paths' -or (@($explicitRevisionBrief.change.paths) -join '|') -cne $explicitPath) {
    throw 'An immutable revision diff displaced the explicit planned path.'
}
$revisionArguments.HeadRef = 'HEAD'
$workspaceBrief = & $briefTool @revisionArguments | ConvertFrom-Json
if ($workspaceBrief.analysis.mode -ne 'intent-inferred' -or @($workspaceBrief.analysis.inferredPaths).Count -eq 0) {
    throw 'HEAD no longer uses the intent-first workspace brief.'
}

$focusedTestPath = 'scripts/ai/task-runtime.test.mjs'
$focusedCommand = "node --test $focusedTestPath"
$policyCommand = './.llm-wiki/wiki.ps1 verify'
$baselineWarning = 'API compatibility baseline unavailable; provide baseRevision to enable compatibility checks.'
$briefArguments = @{
    ProposedPath = $focusedTestPath
    SkipQueryCache = $true
    TestPlanInput = [pscustomobject]@{
        focusedTestFiles = @($focusedTestPath)
        commands = @(
            [pscustomobject]@{ command = $focusedCommand; source = 'focused-test'; priority = 'required'; status = 'pending' }
            [pscustomobject]@{ command = $policyCommand; source = 'policy'; priority = 'required'; status = 'pending' }
        )
        scenarios = @()
        warnings = @($baselineWarning)
    }
}
foreach ($compact in @($false, $true)) {
    $fixtureBrief = & $briefTool @briefArguments -Format Json -Compact:$compact | ConvertFrom-Json
    if ((@($fixtureBrief.focusedChecks.command) -join '|') -cne $focusedCommand -or
        $baselineWarning -notin @($fixtureBrief.warnings)) {
        throw 'The brief omitted its scoped test command or planner warning, or duplicated a policy check.'
    }
}
$textBrief = (& $briefTool @briefArguments -Format Text 6>&1) -join "`n"
if (-not $textBrief.Contains($focusedCommand) -or -not $textBrief.Contains($baselineWarning)) {
    throw 'The text brief omitted its scoped test command or planner warning.'
}
$noFocusedWarning = 'No focused verification was discovered; this is missing coverage evidence, not proof that no checks are needed.'
$briefArguments.TestPlanInput = [pscustomobject]@{ focusedTestFiles = @(); commands = @(); scenarios = @(); warnings = @($noFocusedWarning) }
$fixtureBrief = & $briefTool @briefArguments -Format Json -Compact | ConvertFrom-Json
if (@($fixtureBrief.focusedChecks).Count -ne 0 -or $noFocusedWarning -notin @($fixtureBrief.warnings)) {
    throw 'The brief treated a missing focused plan as available or dropped its warning.'
}

$cases = @(
    [pscustomobject]@{ Intent = 'Update the password reset command handler'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Improve the fasting controller endpoint'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Improve the responsive dashboard component visual layout'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Adjust the admin sidebar button responsive styling'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Change the meals dashboard component and backend API endpoint'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Review the hydration service and progress component'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{ Intent = 'Review repository architecture documentation'; ProposedPath = @(); Compact = $false }
    [pscustomobject]@{ Intent = 'Audit repository correctness reliability concurrency architecture privacy CI operations'; ProposedPath = @(); Compact = $true }
    [pscustomobject]@{
        Intent = 'Update user application behavior'
        ProposedPath = @('Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs')
        Compact = $false
    }
    [pscustomobject]@{ Intent = 'Review a hosted service'; ProposedPath = @('Services/MailInbox/FoodDiary.MailInbox.Infrastructure/Services/MailInboxRetentionHostedService.cs'); Compact = $false }
    [pscustomobject]@{ Intent = 'Review sensitive account data'; ProposedPath = @('Modules/Identity/Contracts/Authentication/Common/AccountCreatedMessage.cs'); Compact = $false }
    [pscustomobject]@{ Intent = 'Review an admin component contract'; ProposedPath = @('FoodDiary.Web.Client/projects/fooddiary-admin/src/app/features/admin-achievements/pages/admin-achievements.ts'); Compact = $false }
    [pscustomobject]@{ Intent = 'Review a domain aggregate'; ProposedPath = @('Shared/FoodDiary.Domain.Primitives/AggregateRoot.cs'); Compact = $false }
    [pscustomobject]@{ Intent = 'Review a backend command contract'; ProposedPath = @('Modules/Users/Application/Commands/AcceptAiConsent/AcceptAiConsentCommand.cs'); Compact = $false }
)
$sqlDurations = [Collections.Generic.List[double]]::new()

$sqliteCandidateRecords = [Collections.Generic.List[int]]::new()

$sqliteImpactCandidates = [Collections.Generic.List[int]]::new()
$sqliteImpactBytes = [Collections.Generic.List[int64]]::new()

$reusedIntentCases = 0
function ConvertTo-FunctionalJson($Brief) {
    $copy = $Brief | ConvertTo-Json -Depth 14 | ConvertFrom-Json
    if ($copy.analysis.PSObject.Properties['compiledIndex']) {
        $copy.analysis.PSObject.Properties.Remove('compiledIndex')
    }
    if ($copy.analysis.PSObject.Properties['impactIndex']) {
        $copy.analysis.PSObject.Properties.Remove('impactIndex')
    }
    return $copy | ConvertTo-Json -Depth 14 -Compress
}

# A scoped MCP brief can skip its second cache lookup without losing evidence.
$bridge = Join-Path $PSScriptRoot 'Invoke-LlmWikiMcpCommand.ps1'
$requestFile = [IO.Path]::GetTempFileName()
try {
    $scoped = @{
        Intent = 'Проверить добавление приёма пищи'
        ProposedPath = @('Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs')
        Format = 'Json'
        Compact = $true
        SkipTestPlan = $true
    }
    # Supplying the resolved diff forces the independent impact reader.
    $resolved = & $diffTool -ChangedPath $scoped.ProposedPath -Projection Brief -Format Json | ConvertFrom-Json
    $expected = & $briefTool @scoped -DiffInput $resolved -SkipQueryCache | ConvertFrom-Json
    $request = @{ schemaVersion = 1; arguments = $scoped }
    [IO.File]::WriteAllText($requestFile, ($request | ConvertTo-Json -Depth 5))
    $output = & $bridge -Command brief -RequestFile $requestFile -WikiPath (Join-Path $PSScriptRoot '../wiki.ps1') -Verbose 4>&1
    $timings = @($output | Where-Object { $_ -is [System.Management.Automation.VerboseRecord] })
    $actual = $output | Where-Object { $_ -is [string] } | ConvertFrom-Json
    if (-not ($timings -match 'reused SQLite impact from the scoped diff') -or ($timings -match 'phase=response-cache') -or
        (ConvertTo-FunctionalJson $actual) -cne (ConvertTo-FunctionalJson $expected)) {
        throw 'Scoped MCP planning must reuse impact and preserve the brief without a second cache lookup.'
    }
} finally {
    [IO.File]::Delete($requestFile)
}

foreach ($case in $cases) {
    $arguments = @{
        Intent = $case.Intent
        ProposedPath = [string[]]@($case.ProposedPath)
        Format = 'Json'
        Limit = 6
        Compact = [bool]$case.Compact
        SkipTestPlan = $true
        SkipQueryCache = $true
    }
    $sqlStopwatch = [Diagnostics.Stopwatch]::StartNew()
    $sqlite = & $briefTool @arguments | ConvertFrom-Json
    $sqlStopwatch.Stop()
    if (@($case.ProposedPath).Count -gt 0 -and
        ($sqlite.analysis.mode -ne 'planned-paths' -or ($sqlite.change.paths -join ',') -cne ($case.ProposedPath -join ','))) {
        throw 'Task brief changed an explicit planned scope.'
    }

    if ($case.Intent -match '^Audit repository' -and
        ([string]$sqlite.analysis.mode -ne 'broad-assessment' -or @($sqlite.change.directModules).Count -ne 0)) {
        throw "$($case.Intent): broad assessment was incorrectly reduced to a feature module."
    }
    if ([string]$sqlite.analysis.impactIndex.source -ne 'sqlite-task-brief-impact' -or
        [string]$sqlite.analysis.impactIndex.selectionMode -ne 'exact-changed-paths' -or
        [int]$sqlite.analysis.impactIndex.returnedRecords -ne [int]$sqlite.analysis.impactIndex.candidateRecords -or
        @($sqlite.analysis.impactIndex.sourceHashes.PSObject.Properties).Count -ne 7) {
        throw "$($case.Intent): SQLite task-brief impact diagnostics are incomplete."
    }

    $sqliteImpactCandidates.Add([int]$sqlite.analysis.impactIndex.candidateRecords)
    $sqliteImpactBytes.Add([int64]$sqlite.analysis.impactIndex.sourceBytesMaterialized)

    if ($sqlite.analysis.mode -eq 'intent-inferred') {
        if ([string]$sqlite.analysis.compiledIndex.source -ne 'sqlite-compiled-index' -or
            -not [bool]$sqlite.analysis.compiledIndex.reusedForDiff -or
            $null -ne $sqlite.analysis.compiledIndex.sourceBytesRead) {
            throw "$($case.Intent): SQLite task-brief intent route did not reuse the compiled context without direct JSON bytes."
        }

        $sqliteCandidateRecords.Add([int]$sqlite.analysis.compiledIndex.candidateRecords)

        $reusedIntentCases++
    }
    $sqlDurations.Add($sqlStopwatch.Elapsed.TotalMilliseconds)
}

$sqlAverage = [Math]::Round(($sqlDurations | Measure-Object -Average).Average, 2)

$averageSqlCandidates = [Math]::Round(($sqliteCandidateRecords | Measure-Object -Average).Average, 2)

$averageImpactCandidates = [Math]::Round(($sqliteImpactCandidates | Measure-Object -Average).Average, 2)
$averageSqlImpactBytes = [Math]::Round(($sqliteImpactBytes | Measure-Object -Average).Average, 2)

Write-Host 'LLM Wiki TaskBrief SQLite behavior checks passed.'
