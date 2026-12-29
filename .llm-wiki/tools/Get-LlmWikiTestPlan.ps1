<#
.SYNOPSIS
Builds the focused Wiki test plan and selects executable test commands.
Здесь собирается план тестов Wiki для изменённых файлов и выбираются команды запуска тестов.
#>
[CmdletBinding()]
param(
    [string]$BaseRef = 'HEAD',
    [string]$HeadRef,
    [string[]]$ChangedPath,
    [string[]]$ProposedPath,
    [string[]]$ExecutedCheck,
    [string]$Intent,
    [object]$DiffInput,
    [object]$PolicyInput,
    [object]$FrontendContractsInput,
    [ValidateSet('Sqlite')]
    [string]$CompiledIndexSource = 'Sqlite',
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text',
    [switch]$Compact,
    [switch]$NoBaseline,
    [ValidateRange(1, 30)]
    [int]$Limit = 12,
    [switch]$SkipQueryCache,
    [switch]$McpScopedPlan
)

$ErrorActionPreference = 'Stop'
$testPlanTiming = [pscustomobject]@{ stopwatch = [Diagnostics.Stopwatch]::StartNew(); previousMs = 0.0 }
function Write-TestPlanTiming([string]$Phase) {
    $elapsedMs = $testPlanTiming.stopwatch.Elapsed.TotalMilliseconds
    Write-Verbose ('Test plan phase={0} durationMs={1} elapsedMs={2}' -f $Phase,
        [Math]::Round($elapsedMs - $testPlanTiming.previousMs, 2), [Math]::Round($elapsedMs, 2))
    $testPlanTiming.previousMs = $elapsedMs
}
$toolsRoot = $PSScriptRoot
$wikiRoot = Split-Path -Parent $toolsRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
. (Join-Path $toolsRoot 'LlmWikiQueryCache.ps1')
. (Join-Path $toolsRoot 'LlmWikiVerificationReceipts.ps1')
$useWorktreeEvidence = Test-LlmWikiWorkspaceHeadRef -HeadRef $HeadRef
$historicalHead = if (-not $useWorktreeEvidence) {
    Resolve-LlmWikiCommitRef -RepositoryRoot $repositoryRoot -Ref $HeadRef
}
$cacheEligible = -not $SkipQueryCache -and $Format -eq 'Json' -and $null -eq $DiffInput -and $null -eq $PolicyInput -and $null -eq $FrontendContractsInput
$queryWorkspace = $null
$verificationReceipts = @(if ($useWorktreeEvidence) {
    $receiptArguments = @{ RepositoryRoot = $repositoryRoot }
    if ($cacheEligible) { $receiptArguments.QueryWorkspaceOut = [ref]$queryWorkspace }
    try {
        Get-LlmWikiVerificationReceipts @receiptArguments
    } catch {
        # A concurrent save can briefly deny OpenRead on Windows. Retry the
        # complete fingerprint once and propagate any subsequent failure.
        $failure = $_.Exception.GetBaseException()
        if ($failure -isnot [IO.IOException] -or $failure.HResult -ne 0x80070020) { throw }
        Write-Verbose 'Retrying test plan evidence after a file sharing violation.'
        Start-Sleep -Milliseconds 75
        $queryWorkspace = $null
        Get-LlmWikiVerificationReceipts @receiptArguments
    }
})
$worktreeExecutedChecks = @(if ($useWorktreeEvidence) { $ExecutedCheck })
$detected = [ordered]@{
    dotnetSdk = [bool](Get-Command dotnet -ErrorAction SilentlyContinue)
    nodeRuntime = [bool](Get-Command node -ErrorAction SilentlyContinue)
    nodeDependencies = [bool](Test-Path -LiteralPath (Join-Path $repositoryRoot 'FoodDiary.Web.Client/node_modules') -PathType Container)
    dockerCompose = [bool](Get-Command docker -ErrorAction SilentlyContinue)
}
Write-TestPlanTiming 'initialization-and-receipts'
# Derive every intent-dependent planning decision before the cache lookup.
# The full MCP plan echoes the request, but only these rules select checks.
$effectivePaths = @(
    @($ChangedPath) + @($ProposedPath) |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        Sort-Object -Unique
)
$callerPathCount = $effectivePaths.Count
$intentOnlyScope = $callerPathCount -eq 0 -and -not $historicalHead -and $BaseRef -eq 'HEAD' -and
    -not $PSBoundParameters.ContainsKey('HeadRef')
$normalizedIntent = ([string]$Intent).ToLowerInvariant()
$databaseIntent = $normalizedIntent -match '\b(database|migration|index|indexes|indices|postgres|postgresql|sql|schema|query plan)\b|\u0431\u0430\u0437(?:\u0430|\u044b|\u0435|\u0443|\u043e\u0439)\s+\u0434\u0430\u043d\u043d|\u043c\u0438\u0433\u0440\u0430\u0446|\u0438\u043d\u0434\u0435\u043a\u0441|\u0441\u0445\u0435\u043c(?:\u0430|\u044b)|\u043f\u043b\u0430\u043d\s+\u0437\u0430\u043f\u0440\u043e\u0441'
$dashboardIntent = $normalizedIntent -match '\bdashboard\b|\u0434\u0430\u0448\u0431\u043e\u0440\u0434'
$wikiInternalIntent = $normalizedIntent -match '\b(llm[- ]?wiki|wiki(?:\.ps1| tooling)?|development mcp|вики)\b'
$wikiOnlyScope = $callerPathCount -gt 0 -and @($effectivePaths | Where-Object { $_.Replace('\','/') -notmatch '^(?:\.llm-wiki/|scripts/ai/)' }).Count -eq 0
$explicitDatabaseIntent = $normalizedIntent -match '\b(database|postgres|postgresql|ef\s*core|migration|query plan)\b|баз.{0,4}\s+данн|миграц|план\s+запрос'
if (($wikiOnlyScope -or ($callerPathCount -eq 0 -and $wikiInternalIntent)) -and -not $explicitDatabaseIntent) { $databaseIntent = $false }
$identitySessionIntent = $normalizedIntent -match '\b(active\s+sessions?|session\s+management|device\s+sessions?|refresh[- ]?tokens?|revoke\s+(?:a\s+)?session|logout\s+all\s+others)\b|\u0441\u0435\u0441\u0441\u0438|\u0443\u0441\u0442\u0440\u043e\u0439\u0441\u0442\u0432|\u043e\u0442\u0437\u044b\u0432.{0,24}\u0441\u0435\u0441\u0441|\u0437\u0430\u0432\u0435\u0440\u0448.{0,24}\u0441\u0435\u0441\u0441'
$assessmentDimensionCount = @(
    [regex]::Matches($normalizedIntent, '\b(correctness|reliability|concurrency|architecture|privacy|security|ci|operations|operational|project|repository|cross-layer|system-wide)\b|корректност|над[её]жност|конкурент|архитектур|приватност|конфиденциальност|безопасност|уязвимост|операц|проект|репозитор') |
        ForEach-Object Value |
        Sort-Object -Unique
).Count
$explicitRepositoryWideIntent = $normalizedIntent -match '\b(entire|whole)\s+(project|repository|codebase)\b|\brepository-wide\b|всего\s+проекта|всей\s+кодовой\s+базы'
$repositoryAssessment = $normalizedIntent -match '\b(audit|assessment|evaluate|review)\b|аудит|оцен' -and
    ($assessmentDimensionCount -ge 3 -or ($explicitRepositoryWideIntent -and $assessmentDimensionCount -ge 2))
$preserveIntentFocus = $intentOnlyScope -and ($identitySessionIntent -or $databaseIntent -or $repositoryAssessment)
$retryIntent = -not [string]::IsNullOrWhiteSpace($Intent) -and $Intent -match '(?i)idempoten|duplicate|retry|replay|deduplic'
$fixedParentIntent = -not [string]::IsNullOrWhiteSpace($Intent) -and $Intent -match '(?i)repository root|repo root|parent traversal|fixed.*\.\.'
$bugIntent = $Intent -match '(?i)\b(bug|fix|regression|defect)\b|\u0438\u0441\u043f\u0440\u0430\u0432|\u043e\u0448\u0438\u0431|\u0440\u0435\u0433\u0440\u0435\u0441\u0441|\u0431\u0430\u0433'

$graphMarker = '.artifacts/llm-wiki/code-graph/code-graph.fingerprint'
if ($McpScopedPlan -and $cacheEligible) {
    if ($worktreeExecutedChecks -or @($verificationReceipts | Where-Object validForCurrentState).Count) {
        Write-Verbose 'Test plan skipped the PowerShell response cache for verification evidence.'
        $cacheEligible = $false
    } elseif ([IO.File]::Exists((Join-Path $repositoryRoot $graphMarker)) -xor
        [IO.File]::Exists((Join-Path $repositoryRoot '.artifacts/llm-wiki/code-graph/code-graph.sqlite'))) {
        Write-Verbose 'Test plan skipped the PowerShell response cache for an incomplete graph publication.'
        $cacheEligible = $false
    }
}
$queryCacheEntry = $null
if ($SkipQueryCache) { Write-Verbose 'Test plan skipped the PowerShell response cache.' }
if ($cacheEligible) {
    $validReceiptFingerprint = Get-LlmWikiSha256 (@(
        $verificationReceipts |
            Where-Object validForCurrentState |
            ForEach-Object { "$($_.normalizedCommand):$($_.recordedAtUtc)" }
    ) -join '|')
    $cacheArguments = @{
        BaseRef = $BaseRef; HeadRef = $(if ($historicalHead) { $historicalHead } else { $HeadRef }); ChangedPath = @($ChangedPath)
        ProposedPath = @($ProposedPath); Intent = $Intent; Compact = [bool]$Compact; Limit = $Limit
        VerificationReceipts = $validReceiptFingerprint; ExecutedCheck = $worktreeExecutedChecks; NoBaseline = [bool]$NoBaseline
        CompiledIndexSource = $CompiledIndexSource
    }
    $cacheOptions = @{ RepositoryRoot = $repositoryRoot; Namespace = 'test-plan'; Arguments = $cacheArguments }
    if ($McpScopedPlan) {
        # Discovery sees the sorted union. Proposed directories also have their
        # own discovery rules, so keep that input separate and preserve ties.
        $cacheArguments.ChangedPath = $effectivePaths
        $cacheArguments.ProposedPath = @($ProposedPath | Sort-Object -Stable)
        $cacheArguments.Intent = [ordered]@{
            database = $databaseIntent; dashboard = $dashboardIntent; sessions = $identitySessionIntent
            assessment = $repositoryAssessment; retry = $retryIntent; fixedParent = $fixedParentIntent; bug = $bugIntent
        }
        $cacheArguments.McpPrerequisites = $detected
        # Planning can use a verified private projection before a graph has
        # been published. A shared marker alone cannot identify its inputs.
        $cacheOptions.DependencyPath = @(
            $graphMarker
            '.llm-wiki/generated/repository-catalog.json'
            '.llm-wiki/generated/csharp-symbol-index.json'
            '.llm-wiki/generated/frontend-index.json'
            '.llm-wiki/generated/frontend-contract-index.json'
        )
    }
    $queryCacheEntry = Get-LlmWikiQueryCacheEntry @cacheOptions -VerifiedWorkspace $queryWorkspace
    $cachedTestPlan = Read-LlmWikiQueryCache -Entry $queryCacheEntry
    if ($McpScopedPlan -and $null -ne $cachedTestPlan) {
        $pendingPlan = $cachedTestPlan | ConvertFrom-Json
        # Valid JSON alone does not identify a reusable pending plan.
        if ($pendingPlan -isnot [pscustomobject] -or -not $pendingPlan.PSObject.Properties['commands'] -or
            $pendingPlan.commands -isnot [array] -or @($pendingPlan.commands | Where-Object status -ne 'pending').Count -or
            ($Compact -and -not $pendingPlan.PSObject.Properties['compact']) -or
            (-not $Compact -and -not $pendingPlan.PSObject.Properties['intent'])) {
            $cachedTestPlan = $null
            $queryCacheEntry.missReason = 'invalid pending plan'
        } elseif (-not $Compact) {
            $pendingPlan.intent = $Intent
            $cachedTestPlan = $pendingPlan | ConvertTo-Json -Depth 8
        }
    }
    if ($null -ne $cachedTestPlan) {
        Write-TestPlanTiming 'response-cache-hit'
        Write-Output $cachedTestPlan
        exit 0
    }
    Write-Verbose "Test plan PowerShell response cache miss: $($queryCacheEntry.missReason)"
}
. (Join-Path $toolsRoot 'LlmWikiModuleTestRoots.ps1')
. (Join-Path $toolsRoot 'LlmWikiProjectLookup.ps1')
. (Join-Path $toolsRoot 'LlmWikiSourceInventory.ps1')
. (Join-Path $toolsRoot 'LlmWikiNativeTestDiscovery.ps1')
. (Join-Path $toolsRoot 'LlmWikiFrontendTestRunner.ps1')
$testSourceContents = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$nativeScanner = $null
$moduleTestRoots = @(Get-LlmWikiModuleTestRoots -RepositoryRoot $repositoryRoot)
$historicalFiles = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$planWarnings = [Collections.Generic.List[string]]::new()
if ($historicalHead) {
    foreach ($file in Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-tree', '--full-tree', '-r', '--name-only', $historicalHead, '--')) {
        $null = $historicalFiles.Add($file)
    }
}
function Test-LlmWikiPlanFile([string]$Path) {
    $relativePath = ConvertTo-LlmWikiRepositoryPath $Path
    if ($historicalHead) { return $historicalFiles.Contains($relativePath) }
    return Test-Path -LiteralPath (Join-Path $repositoryRoot $relativePath) -PathType Leaf
}
function Get-LlmWikiPlanSource([string]$Path) {
    $relativePath = ConvertTo-LlmWikiRepositoryPath $Path
    if (-not (Test-LlmWikiPlanFile $relativePath)) { return }
    if ($historicalHead) {
        return (Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @('cat-file', 'blob', ($historicalHead + ':' + $relativePath))).StandardOutput
    }
    [IO.File]::ReadAllText((Join-Path $repositoryRoot $relativePath))
}
function Get-LlmWikiHistoricalDirectoryFiles([string]$Directory, [switch]$Recurse) {
    $directoryPath = (ConvertTo-LlmWikiRepositoryPath $Directory).TrimEnd('/')
    $prefix = if ($directoryPath) { "$directoryPath/" } else { '' }
    foreach ($path in $historicalFiles) {
        if ($path.StartsWith($prefix, [StringComparison]::Ordinal) -and
            ($Recurse -or -not $path.Substring($prefix.Length).Contains('/'))) { $path }
    }
}
function Get-LlmWikiRunnerProperty([object]$Manifest, [string[]]$Names) {
    foreach ($name in $Names) {
        if ($null -eq $Manifest -or -not $Manifest.PSObject.Properties[$name]) { return }
        $Manifest = $Manifest.PSObject.Properties[$name].Value
    }
    $Manifest
}
$frontendPackage = Get-LlmWikiPlanSource 'FoodDiary.Web.Client/package.json' | ConvertFrom-Json
$frontendWorkspace = Get-LlmWikiPlanSource 'FoodDiary.Web.Client/angular.json' | ConvertFrom-Json
$frontendScripts = Get-LlmWikiRunnerProperty $frontendPackage 'scripts'
$common = @{ BaseRef = $BaseRef; Format = 'Json' }
if ($PSBoundParameters.ContainsKey('HeadRef')) {
    $common.HeadRef = if ($historicalHead) { $historicalHead } else { $HeadRef }
}
if ($identitySessionIntent -and $intentOnlyScope) {
    $identitySessionGroundingPaths = @(
        'Modules/Identity/Domain/Entities/Users/UserRefreshTokenSession.cs'
        'Modules/Identity/Application/Authentication/Services/AuthenticationTokenService.cs'
        'Modules/Identity/Application/Authentication/Commands/RefreshToken/RefreshTokenCommandHandler.cs'
        'Modules/Identity/Infrastructure/Persistence/Users/RefreshTokenSessionRepository.cs'
        'Modules/Identity/Infrastructure/Model/Configurations/Authentication/UserRefreshTokenSessionConfiguration.cs'
        'Modules/Identity/Presentation/Features/Auth/AuthSessionController.cs'
        'Modules/Identity/Presentation/Features/Auth/AuthSessionLifecycleController.cs'
        'FoodDiary.Web.Client/src/app/interceptor/auth.interceptor.ts'
        'FoodDiary.Web.Client/src/app/features/profile/pages/user-manage-sections/security-card/user-manage-security-card.ts'
        'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AuthSessionLifecycleControllerTests.cs'
    ) | Where-Object { Test-Path -LiteralPath (Join-Path $repositoryRoot $_) }
    $effectivePaths = @($effectivePaths + $identitySessionGroundingPaths | Sort-Object -Unique)
}
if ($effectivePaths.Count -gt 0) {
    $common.ChangedPath = $effectivePaths
} elseif ($repositoryAssessment -and $intentOnlyScope) {
    # A repository assessment is intentionally broader than the current diff.
    # Keep an unrelated dirty worktree out of its evidence selection.
    $common.ChangedPath = @()
}

$diffArguments = @{} + $common
$diffArguments.Limit = [Math]::Min($Limit, 20)
$diffArguments.CompiledIndexSource = $CompiledIndexSource
$diff = if ($null -ne $DiffInput) { $DiffInput } else {
    if ($null -eq $FrontendContractsInput) { $diffArguments.TestPlanContractsOut = [ref]$FrontendContractsInput }
    & (Join-Path $toolsRoot 'Get-LlmWikiDiffContext.ps1') @diffArguments -Projection TestPlan | ConvertFrom-Json
}
Write-TestPlanTiming 'cache-and-diff'
if (-not $preserveIntentFocus -and $effectivePaths.Count -eq 0) {
    $effectivePaths = @($diff.changedPaths)
}
$selectorPaths = @(
    $(if ($effectivePaths.Count -gt 0) { $effectivePaths } else { $diff.changedPaths }) |
        ForEach-Object { ConvertTo-LlmWikiRepositoryPath ([string]$_) } |
        Sort-Object -Unique
)
$scopes = @($diff.scopes)
$frontendOnlyChange = $effectivePaths.Count -gt 0 -and @($effectivePaths | Where-Object { $_ -notmatch '^FoodDiary\.Web\.Client/' }).Count -eq 0
$stylesheetOnly = $frontendOnlyChange -and @($effectivePaths | Where-Object { $_ -notmatch '\.(?:scss|css)$' }).Count -eq 0
$scenarios = [System.Collections.Generic.List[object]]::new()
$directTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$declaredTypeTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$plannedDirectoryTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$siblingTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$consumerTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$behavioralIntentTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$neighborTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$repositoryAssessmentTests = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$plannedTestProjects = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
foreach ($projectPath in @($selectorPaths | Where-Object {
    $_ -match '\.csproj$' -and $_ -match '(^|/)(tests?|__tests__)(/|$)|Tests?\.csproj$'
})) {
    if (Test-LlmWikiPlanFile $projectPath) { $null = $plannedTestProjects.Add($projectPath) }
}
$repositoryAntipatterns = [System.Collections.Generic.List[object]]::new()
$directConsumerProjects = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$changedTestFiles = @(
    $effectivePaths |
        Where-Object { $_ -match '\.cs$' -and $_ -match '(^|/)tests/' -or $_ -match '\.(spec|test)\.ts$' } |
        Sort-Object -Unique
)
# Changed tests are the first, non-displaceable group. Count them after the
# same eligibility and deduplication checks used for the returned plan.
$rankedFocusedTests = [System.Collections.Generic.List[object]]::new()
$rankedSeen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
function Add-RankedTests {
    param([string[]]$Paths, [int]$Rank, [string]$Reason)
    foreach ($path in @($Paths)) {
        if ($frontendOnlyChange -and $path -match '\.cs$') { continue }
        if ($historicalHead -and -not (Test-LlmWikiPlanFile $path)) { continue }
        if ([string]::IsNullOrWhiteSpace($path) -or -not $rankedSeen.Add($path)) { continue }
        $rankedFocusedTests.Add([pscustomobject]@{
            path = $path
            rank = $Rank
            priority = if ($Rank -ge 90) { 'required' } elseif ($Rank -ge 70) { 'recommended' } else { 'contextual' }
            reason = $Reason
        })
    }
}
Add-RankedTests $changedTestFiles 100 'changed-test'
$filledByChangedTests = -not $intentOnlyScope -and $rankedFocusedTests.Count -ge $Limit
if ($filledByChangedTests) { Write-TestPlanTiming 'changed-tests-fill-limit' }
$powerShellTestPattern = '^(?:\.llm-wiki/tools|scripts)/Test-[A-Za-z0-9_.-]+\.ps1$'
$changedPowerShellTests = @($selectorPaths | Where-Object { $_ -match $powerShellTestPattern -and (Test-LlmWikiPlanFile $_) })
$relatedPowerShellTests = @($selectorPaths |
    Where-Object { $_ -match '^(?:\.llm-wiki/tools|scripts)/(?:Get|Set|Write|Build|Find|Invoke|Manage|Update|New)-[A-Za-z0-9_.-]+\.ps1$' } |
    ForEach-Object { $_ -replace '/[^/-]+-(?<name>[^/]+)\.ps1$', '/Test-${name}.ps1' } |
    Where-Object { Test-LlmWikiPlanFile $_ } |
    Sort-Object -Unique)
$nodeTestPathPattern = '\.(?:spec|test)\.[cm]?js$'
$nodeCommandPathPattern = '^(?:[A-Za-z0-9_.][A-Za-z0-9_.-]*/)*[A-Za-z0-9_.][A-Za-z0-9_.-]*\.[cm]?js$'
$nodeDirectoryPathPattern = '^(?:[A-Za-z0-9_.][A-Za-z0-9_.-]*/)*[A-Za-z0-9_.][A-Za-z0-9_.-]*$'
$nodeExcludedPathPattern = '(^|/)(?:\.\.?|node_modules|\.artifacts|bin|obj|dist|coverage)(/|$)'
$nodeImportsByTest = [Collections.Generic.Dictionary[string,string[]]]::new([StringComparer]::Ordinal)
function Get-LlmWikiNodeTestPaths([string]$Directory, [switch]$Recurse) {
    $directoryPath = (ConvertTo-LlmWikiRepositoryPath $Directory).TrimEnd('/')
    if ($directoryPath -and ($directoryPath -notmatch $nodeDirectoryPathPattern -or $directoryPath -match $nodeExcludedPathPattern)) { return }
    if ($historicalHead) {
        Get-LlmWikiHistoricalDirectoryFiles $directoryPath -Recurse:$Recurse |
            Where-Object { $_ -match $nodeTestPathPattern -and $_ -notmatch $nodeExcludedPathPattern }
    } else {
        $absolutePath = if ($directoryPath) { Join-Path $repositoryRoot $directoryPath } else { $repositoryRoot }
        Get-ChildItem -LiteralPath $absolutePath -File -Recurse:$Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match $nodeTestPathPattern } |
            ForEach-Object { $_.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/') } |
            Where-Object { $_ -notmatch $nodeExcludedPathPattern }
    }
}
function Get-LlmWikiNodeTestImports([string]$Path) {
    if ($Path -notmatch $nodeCommandPathPattern -or $Path -match $nodeExcludedPathPattern) { return }
    if (-not $nodeImportsByTest.ContainsKey($Path)) {
        $source = Get-LlmWikiPlanSource $Path
        if (-not $source) { return }
        $pattern = '(?m)^[ \t]*(?:import[ \t]+(?:[^''";]*?\bfrom\s*)?[''"](?<module>[^''"\r\n]+)[''"]|(?:(?:const|let|var)\s+[^;=]+=\s*)?require\s*\(\s*[''"](?<module>[^''"\r\n]+)[''"]\s*\))'
        $nodeImportsByTest[$Path] = @([regex]::Matches($source, $pattern) | ForEach-Object { $_.Groups['module'].Value })
    }
    $nodeImportsByTest[$Path]
}

$nodeScope = if (-not $preserveIntentFocus) { $effectivePaths }
$nodePaths = @($nodeScope | ForEach-Object { ConvertTo-LlmWikiRepositoryPath ([string]$_) } | Where-Object {
    $_ -match $nodeCommandPathPattern -and $_ -notmatch $nodeExcludedPathPattern
} | Sort-Object -Unique)
$changedNodeTests = [Collections.Generic.List[string]]::new()
$relatedNodeTests = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
foreach ($scopeGroup in @($nodePaths | Group-Object { Split-Path -Parent $_ })) {
    $sourceNames = @($scopeGroup.Group | Where-Object { $_ -notmatch $nodeTestPathPattern } | ForEach-Object { [IO.Path]::GetFileName($_) })
    $testPaths = @($scopeGroup.Group | Where-Object { $_ -match $nodeTestPathPattern })
    if ($sourceNames.Count -gt 0) {
        $testPaths += @(Get-LlmWikiNodeTestPaths $scopeGroup.Name)
    }
    $sourceImports = @($sourceNames | ForEach-Object { "./$_" })
    foreach ($testPath in @($testPaths | Sort-Object -Unique)) {
        $imports = @(Get-LlmWikiNodeTestImports $testPath)
        if ('node:test' -cnotin $imports) { continue }
        if ($testPath -cin $scopeGroup.Group) {
            $changedNodeTests.Add($testPath)
            continue
        }
        $sourceName = [IO.Path]::GetFileName($testPath) -replace '\.(?:spec|test)\.([cm]?js)$', '.$1'
        if ($sourceName -cin $sourceNames -or @($imports | Where-Object { $_ -cin $sourceImports }).Count -gt 0) {
            $null = $relatedNodeTests.Add($testPath)
        }
    }
}
$nodeSourcePaths = @($nodePaths | Where-Object { $_ -notmatch $nodeTestPathPattern })
if ($nodeSourcePaths.Count -gt 0) {
    $absoluteNodeSources = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $sourceNames = @($nodeSourcePaths | ForEach-Object {
        $null = $absoluteNodeSources.Add([IO.Path]::GetFullPath((Join-Path $repositoryRoot $_)))
        [regex]::Escape([IO.Path]::GetFileName($_))
    } | Sort-Object -Unique)
    $testPathspecs = @(':(glob)**/*.test.js', ':(glob)**/*.test.cjs', ':(glob)**/*.test.mjs',
        ':(glob)**/*.spec.js', ':(glob)**/*.spec.cjs', ':(glob)**/*.spec.mjs')
    foreach ($sourcePattern in (Split-LlmWikiGitGrepAlternatives -Alternative $sourceNames)) {
        $grepArguments = @('grep', '--full-name', '-l', '-E', '-e', $sourcePattern) + @($historicalHead | Where-Object { $_ }) + @('--') + $testPathspecs
        foreach ($candidate in (Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments $grepArguments -AllowedExitCode @(0, 1))) {
            $testPath = if ($historicalHead) { $candidate.Substring($historicalHead.Length + 1) } else { $candidate }
            if ($testPath -notmatch $nodeCommandPathPattern -or $testPath -match $nodeExcludedPathPattern -or
                $testPath -cin $changedNodeTests -or $relatedNodeTests.Contains($testPath)) { continue }
            $imports = @(Get-LlmWikiNodeTestImports $testPath)
            if ('node:test' -cnotin $imports) { continue }
            $testDirectory = [IO.Path]::GetDirectoryName((Join-Path $repositoryRoot $testPath))
            foreach ($specifier in @($imports | Where-Object { $_ -cmatch '^\.{1,2}/[A-Za-z0-9_./-]+$' })) {
                if ($absoluteNodeSources.Contains([IO.Path]::GetFullPath((Join-Path $testDirectory $specifier)))) {
                    $null = $relatedNodeTests.Add($testPath)
                    break
                }
            }
        }
    }
}
if ($databaseIntent) {
    $null = $behavioralIntentTests.Add('Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/MigrationSafetyIntegrationTests.cs')
    $null = $behavioralIntentTests.Add('Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/QueryPlanIntegrationTests.cs')
    if ($dashboardIntent) {
        $null = $behavioralIntentTests.Add('Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/ComposedDashboardReadServiceTests.cs')
        $null = $behavioralIntentTests.Add('Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard/DashboardBodyReadServiceTests.cs')
    }
}
if ($identitySessionIntent) {
    foreach ($sessionTest in @(
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/ActiveSessionManagementTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationTokenServiceTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/RefreshTokenCommandHandlerTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/JwtTokenGeneratorTests.cs'
        'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AuthSessionLifecycleControllerTests.cs'
        'Platform/tests/FoodDiary.Presentation.Api.Tests/CurrentRefreshSessionIdModelBinderTests.cs'
        'Hosts/tests/FoodDiary.Web.Api.Tests/Extensions/SwaggerOperationFilterTests.cs'
        'FoodDiary.Web.Client/src/app/interceptor/auth.interceptor.spec.ts'
        'FoodDiary.Web.Client/src/app/features/profile/lib/active-sessions.facade.spec.ts'
        'FoodDiary.Web.Client/src/app/features/profile/pages/user-manage-sections/security-card/user-manage-security-card.spec.ts'
    )) {
        if (Test-LlmWikiPlanFile $sessionTest) {
            $null = $behavioralIntentTests.Add($sessionTest)
        }
    }
}

foreach ($proposedDirectory in @($ProposedPath)) {
    if ([string]::IsNullOrWhiteSpace([string]$proposedDirectory)) { continue }
    $normalizedDirectory = (ConvertTo-LlmWikiRepositoryPath ([string]$proposedDirectory)).TrimEnd('/')
    $absoluteDirectory = Join-Path $repositoryRoot $normalizedDirectory
    if (Test-LlmWikiPlanFile $normalizedDirectory) { continue }
    $isBackendTestDirectory = $normalizedDirectory -match '(?i)(^|/)(tests?|__tests__)(/|$)|(^|/)[^/]*Tests?$'
    $directoryTests = @(& {
        if ($historicalHead) {
            if ($isBackendTestDirectory) {
                foreach ($project in Get-LlmWikiHistoricalDirectoryFiles $normalizedDirectory | Where-Object { $_ -match '\.csproj$' }) {
                    $null = $plannedTestProjects.Add($project)
                }
            }
            Get-LlmWikiHistoricalDirectoryFiles $normalizedDirectory -Recurse
        } elseif (Test-Path -LiteralPath $absoluteDirectory -PathType Container) {
            if ($isBackendTestDirectory) {
                foreach ($project in Get-ChildItem -LiteralPath $absoluteDirectory -Filter '*.csproj' -File -ErrorAction SilentlyContinue) {
                    $null = $plannedTestProjects.Add($project.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/'))
                }
            }
            # Prune generated trees before descent, even when the test limit is never reached.
            Get-LlmWikiSourceFiles -RepositoryRoot $absoluteDirectory -Filter '*' -ExcludedDirectory @('bin', 'obj', 'node_modules', '.artifacts') -ExcludeSystem |
                ForEach-Object { $_.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/') }
        }
    } | Where-Object {
        $_ -notmatch '(^|/)(?:bin|obj|node_modules|\.artifacts)(/|$)' -and
            ($_ -match '\.(?:spec|test)\.ts$' -or $_ -match $nodeTestPathPattern -or
                ($isBackendTestDirectory -and $_ -match '\.cs$'))
    } | Select-Object -First (($Limit * 2) + 1))
    if ($directoryTests.Count -gt ($Limit * 2)) { continue }
    foreach ($testPath in $directoryTests) {
        if ($testPath -match $nodeTestPathPattern -and 'node:test' -cnotin @(Get-LlmWikiNodeTestImports $testPath)) { continue }
        $null = $plannedDirectoryTests.Add($testPath)
    }
}

foreach ($changedPath in @($effectivePaths | Where-Object {
    $_ -match '^FoodDiary\.Web\.Client/.+\.(ts|html|scss)$' -and
    $_ -notmatch '\.(spec|test)\.ts$'
})) {
    [string]$siblingTestPath = $changedPath -replace '\.(ts|html|scss)$', '.spec.ts'
    if (Test-LlmWikiPlanFile $siblingTestPath) {
        $null = $siblingTests.Add($siblingTestPath)
    }
}

Write-TestPlanTiming 'selectors'

$changedDeclaredTypeNames = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$productionSources = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
$changedCSharpConsumerNames = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$changedTypeNames = @($effectivePaths | Where-Object {
    -not $historicalHead -and $_ -match '\.(cs|ts)$' -and $_ -notmatch '\.(spec|test)\.ts$'
} | ForEach-Object {
    $searchCSharpConsumers = $_ -match '\.cs$' -and $_ -notmatch '(^|/)(tests?|__tests__)/|\.Tests?/'
    if ($filledByChangedTests -and -not $searchCSharpConsumers) { return }
    $changedSourcePath = Join-Path $repositoryRoot $_
    if (Test-Path -LiteralPath $changedSourcePath -PathType Leaf) {
        $sourceText = [IO.File]::ReadAllText($changedSourcePath)
        if ($searchCSharpConsumers -and -not $filledByChangedTests) { $productionSources[$_.Replace('\','/')] = $sourceText }
        $patterns = if ($_ -match '\.ts$') {
            @(
                '(?m)^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum|function)\s+([A-Za-z_$][\w$]*)'
                '(?m)^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)'
            )
        } else {
            @(
                '(?m)^\s*(?:(?:public|internal|protected|private|sealed|abstract|static|partial|readonly|ref)\s+)*(?:class|interface|record(?:\s+(?:struct|class))?|struct|enum)\s+([A-Za-z_][\w]*)'
                '(?m)^\s*(?:public\s+|internal\s+|protected\s+|private\s+)(?:static\s+|virtual\s+|override\s+|abstract\s+|async\s+)*(?:[A-Za-z_][\w.<>?\[\],]*\s+)+([A-Za-z_][\w]*)\s*\('
            )
        }
        for ($patternIndex = 0; $patternIndex -lt $patterns.Count; $patternIndex++) {
            $pattern = $patterns[$patternIndex]
            foreach ($match in [regex]::Matches($sourceText, $pattern)) {
                # A mediator entrypoint shared by thousands of handlers cannot
                # establish a consumer relationship without the declaring type.
                if ($searchCSharpConsumers -and $patternIndex -gt 0 -and (
                    $match.Groups[1].Value -in @('Handle', 'HandleAsync') -or $match.Value -match '^\s*private\b'
                )) { continue }
                if ($match.Groups[1].Value.Length -ge 5) {
                    $name = $match.Groups[1].Value
                    if ($patternIndex -eq 0) { $null = $changedDeclaredTypeNames.Add($name) }
                    if ($searchCSharpConsumers) { $null = $changedCSharpConsumerNames.Add($name) }
                    $name
                }
            }
        }
    }
} | Sort-Object -Unique)
$scanTask = $null
if ($changedTypeNames.Count -gt 0) {
    # Production consumers also need Roslyn when no more tests can be selected.
    $nativeScanner = Get-LlmWikiNativeTestScanner -RepositoryRoot $repositoryRoot
}
if ($changedTypeNames.Count -gt 0 -and -not $filledByChangedTests) {
    $escapedTypeNames = @($changedTypeNames | ForEach-Object { [regex]::Escape($_) })
    $typePatterns = @(Split-LlmWikiGitGrepAlternatives -Alternative $escapedTypeNames | ForEach-Object {
        [regex]::new(('\b(?:' + $_ + ')\b'), [Text.RegularExpressions.RegexOptions]::IgnoreCase)
    })
    $declaredTypePatterns = if ($changedDeclaredTypeNames.Count -gt 0) {
        @(Split-LlmWikiGitGrepAlternatives -Alternative @($changedDeclaredTypeNames | ForEach-Object { [regex]::Escape($_) }) | ForEach-Object {
            [regex]::new(('\b(?:' + $_ + ')\b'), [Text.RegularExpressions.RegexOptions]::IgnoreCase)
        })
    } else { @() }
    $testFiles = @()
    $testRoots = [Collections.Generic.List[string]]::new()
    $testRoots.Add('tests')
    $testRoots.Add('Hosts/tests')
    $testRoots.Add('Platform/tests')
    $testRoots.Add('Shared/tests')
    $testRoots.Add('Tooling/tests')
    # Cross-language checks come from the HTTP/consumer graph, not a textual
    # occurrence of a C# method in an Angular spec.
    if (@($effectivePaths | Where-Object { $_ -match '\.ts$' }).Count) {
        $testRoots.Add('FoodDiary.Web.Client/src')
    }
    foreach ($moduleTestRoot in $moduleTestRoots) { $testRoots.Add($moduleTestRoot) }
    if (@($effectivePaths | Where-Object { $_ -match '^Services/MailRelay/' }).Count -gt 0) { $testRoots.Add('Services/MailRelay/tests') }
    if (@($effectivePaths | Where-Object { $_ -match '^Services/MailInbox/' }).Count -gt 0) { $testRoots.Add('Services/MailInbox/tests') }
    if ($null -ne $nativeScanner) {
        $scanTask = $nativeScanner::ScanAsync($repositoryRoot, $testRoots.ToArray(), [regex[]]@($typePatterns), [regex[]]@($declaredTypePatterns))
    } else {
        foreach ($testRoot in $testRoots) {
            $absoluteTestRoot = Join-Path $repositoryRoot $testRoot
            if (-not (Test-Path -LiteralPath $absoluteTestRoot)) { continue }
            $testFiles += @(
                Get-LlmWikiSourceFiles -RepositoryRoot $absoluteTestRoot -Filter '*' -ExcludedDirectory @('bin','obj','.artifacts','node_modules') -ExcludeSystem |
                    Where-Object {
                        $_.FullName -notmatch '[\\/](?:bin|obj|\.artifacts|node_modules)[\\/]' -and
                        ($_.Extension -eq '.cs' -or $_.Name -match '\.(spec|test)\.ts$')
                    }
            )
        }
        Write-TestPlanTiming 'test-source-inventory'
        foreach ($testFile in $testFiles) {
            $content = ''
            if (-not $testSourceContents.TryGetValue($testFile.FullName, [ref]$content)) {
                $content = [IO.File]::ReadAllText($testFile.FullName)
                $testSourceContents[$testFile.FullName] = $content
            }
            $relative = $testFile.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/')
            $typeMatch = $false
            foreach ($pattern in $typePatterns) {
                if ($pattern.IsMatch($content)) { $typeMatch = $true; break }
            }
            # Declared names are a subset of all changed names. Files without any
            # changed name cannot contain declaration evidence either.
            if (-not $typeMatch) { continue }
            $null = $directTests.Add($relative)
            foreach ($pattern in $declaredTypePatterns) {
                if ($pattern.IsMatch($content)) { $null = $declaredTypeTests.Add($relative); break }
            }
        }
        Write-TestPlanTiming 'test-source-matching'
    }
}
# Policy and consumer discovery do not read the scanner's result. Always join
# the request-owned task, including when one of these independent lookups fails.
try {
    if ($null -ne $scanTask) { Write-TestPlanTiming 'native-test-scan-start' }
    $policy = if ($null -ne $PolicyInput) { $PolicyInput } else {
        & (Join-Path $toolsRoot 'Test-LlmWikiChangePolicy.ps1') @common | ConvertFrom-Json
    }
    $ruleIds = @($policy.matchedRules | ForEach-Object { if ($_.PSObject.Properties['id']) { $_.id } } | Where-Object { $_ })
    Write-TestPlanTiming 'change-policy'
    $frontendContractPath = Join-Path $wikiRoot 'generated/frontend-contract-index.json'
    # Component declarations and external templates are the only inputs to this lookup.
    # Filter on the resolved diff so a mixed plan still finds frontend consumers.
    $needsFrontendContracts = $null -ne $FrontendContractsInput -or @(@($diff.changedPaths) -match '^FoodDiary\.Web\.Client/|\.(?:ts|html)$').Count -gt 0
    if ($needsFrontendContracts -and (Test-Path -LiteralPath $frontendContractPath)) {
        $frontendContracts = if ($null -ne $FrontendContractsInput) { $FrontendContractsInput } else {
            . (Join-Path $PSScriptRoot 'Ensure-LlmWikiSqliteProjection.ps1')
            $frontendImpact = Invoke-LlmWikiSqliteQuery -Arguments @{ Action = 'task-brief-impact'; ChangedPath = @($diff.changedPaths) }
            Write-TestPlanTiming 'frontend-contract-impact'
            $frontendImpact.groups.frontendContract
        }
        $changedComponents = @(
            $frontendContracts.components |
                Where-Object { $_.path -in @($diff.changedPaths) -or $_.templatePath -in @($diff.changedPaths) }
        )
        foreach ($component in $changedComponents) {
            foreach ($consumer in @($frontendContracts.consumerEdges | Where-Object component -eq $component.class)) {
                $consumerSpec = $consumer.consumerPath -replace '\.html$', '.spec.ts'
                if (Test-Path -LiteralPath (Join-Path $repositoryRoot $consumerSpec)) {
                    $null = $consumerTests.Add($consumerSpec)
                }
            }
        }
    }

    Write-TestPlanTiming 'scope-frontend-and-symbols'
    if ($changedCSharpConsumerNames.Count -gt 0) {
        $trackedCSharpFileSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        $escapedConsumerNames = @($changedCSharpConsumerNames | ForEach-Object { [regex]::Escape($_) })
        foreach ($consumerNamesPattern in @(Split-LlmWikiGitGrepAlternatives -Alternative $escapedConsumerNames)) {
            $consumerPattern = "(^|[^A-Za-z0-9_])($consumerNamesPattern)([^A-Za-z0-9_]|$)"
            foreach ($trackedCSharpFile in @(Invoke-LlmWikiGitPathList `
                    -RepositoryRoot $repositoryRoot `
                    -Arguments @('grep', '-l', '-E', $consumerPattern, '--', '*.cs') `
                    -AllowedExitCode @(0, 1) `
                    -FailureMessage 'Unable to search C# consumers for the focused test plan.')) {
                $null = $trackedCSharpFileSet.Add($trackedCSharpFile)
            }
        }
        Write-TestPlanTiming 'consumer-git-search'
        # Large migration snapshots often match only string literals. Keep
        # them eligible, but try ordinary code in the same project first.
        $trackedCSharpFiles = @($trackedCSharpFileSet | Sort-Object { $_ -match '\.Designer\.cs$|ModelSnapshot\.cs$' }, { $_ })
        $projectByDirectory = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        $changedPathSet = [Collections.Generic.HashSet[string]]::new([string[]]@($diff.changedPaths), [StringComparer]::OrdinalIgnoreCase)
        $validatedFiles = 0
        foreach ($relativeSource in $trackedCSharpFiles) {
            $normalizedSource = $relativeSource.Replace('\', '/')
            if ($changedPathSet.Contains($normalizedSource) -or $normalizedSource -match '(?i)(^|/)(tests?|__tests__)/|\.Tests?/') { continue }
            # One real identifier establishes this project's dependency. Resolve
            # the nearest project for each file so nested projects stay distinct.
            $absoluteSource = [IO.Path]::Combine($repositoryRoot, $relativeSource)
            $directory = [IO.Path]::GetDirectoryName($absoluteSource)
            $project = ''
            if (-not $projectByDirectory.TryGetValue($directory, [ref]$project)) {
                $project = Find-LlmWikiNearestProject -RepositoryRoot $repositoryRoot -Directory $directory -Cache $projectByDirectory
            }
            if (-not $project -or $directConsumerProjects.Contains($project)) { continue }
            if ($null -ne $nativeScanner) {
                $validatedFiles++
                $code = [IO.File]::ReadAllText($absoluteSource)
                if (-not $nativeScanner::HasIdentifier($code, $changedCSharpConsumerNames)) { continue }
            }
            $null = $directConsumerProjects.Add($project)
        }
        Write-Verbose "Consumer candidates=$($trackedCSharpFiles.Count) parsed=$validatedFiles projects=$($directConsumerProjects.Count)"
    }
    Write-TestPlanTiming 'consumer-discovery'
} finally {
    if ($null -ne $scanTask) { $scan = $scanTask.GetAwaiter().GetResult() }
}
$sourceTests = @()
if ($null -ne $scanTask) {
    $testSourceContents = $scan.Contents
    if ($productionSources.Count -gt 0) {
        $sourceTests = $nativeScanner::FocusedTests($repositoryRoot, $productionSources, $scan)
    }
    foreach ($relative in $scan.Direct) { $null = $directTests.Add($relative) }
    foreach ($relative in $scan.Declared) { $null = $declaredTypeTests.Add($relative) }
    Write-TestPlanTiming 'native-test-scan-wait-and-merge'
}
function Test-PlanPathAffinity([string]$Path, [string[]]$Tokens) {
    if ($Tokens.Count -eq 0) { return $true }
    $normalized = $Path.ToLowerInvariant()
    foreach ($token in $Tokens) {
        if ($normalized.Contains($token)) { return $true }
    }
    return $false
}
if (-not $filledByChangedTests -and $retryIntent) {
    $behaviorAffinity = @($effectivePaths | ForEach-Object {
        [regex]::Matches(([string]$_).ToLowerInvariant(), '[a-z0-9]+') | ForEach-Object Value
    } | Where-Object { $_.Length -ge 5 -and $_ -notin @('fooddiary', 'modules', 'application', 'infrastructure', 'presentation', 'services') } | Sort-Object -Unique)
    $behaviorRoots = [string[]](@('tests', 'Services/MailRelay/tests', 'Services/MailInbox/tests') + $moduleTestRoots)
    if ($null -eq $nativeScanner) { $nativeScanner = Get-LlmWikiNativeTestScanner -RepositoryRoot $repositoryRoot }
    if ($null -ne $nativeScanner) {
        $behaviorPattern = [regex]::new('idempoten|duplicate|retry|replay|deduplic', [Text.RegularExpressions.RegexOptions]::IgnoreCase)
        $behaviorScan = $nativeScanner::Scan($repositoryRoot, $behaviorRoots, [regex[]]@($behaviorPattern), [regex[]]@(), $testSourceContents, $true)
        $testSourceContents = $behaviorScan.Contents
        foreach ($relative in $behaviorScan.Direct) {
            if (Test-PlanPathAffinity $relative $behaviorAffinity) {
                $null = $behavioralIntentTests.Add($relative)
            }
        }
    } else {
        foreach ($testRoot in $behaviorRoots) {
            $absoluteTestRoot = Join-Path $repositoryRoot $testRoot
            if (-not (Test-Path -LiteralPath $absoluteTestRoot -PathType Container)) { continue }
            foreach ($testFile in Get-LlmWikiSourceFiles -RepositoryRoot $absoluteTestRoot -Filter '*.cs' -ExcludedDirectory @('bin','obj','.artifacts','node_modules') -ExcludeSystem) {
                if ($testFile.FullName -match '[\\/](?:bin|obj|\.artifacts|node_modules)[\\/]') { continue }
                $relative = $testFile.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/')
                $content = ''
                if (-not $testSourceContents.TryGetValue($testFile.FullName, [ref]$content)) {
                    $content = [IO.File]::ReadAllText($testFile.FullName)
                    $testSourceContents[$testFile.FullName] = $content
                }
                if ($content -notmatch '(?i)idempoten|duplicate|retry|replay|deduplic') { continue }
                if (Test-PlanPathAffinity $relative $behaviorAffinity) {
                    $null = $behavioralIntentTests.Add($relative)
                }
            }
        }
    }
}
if ($repositoryAssessment) {
    foreach ($assessmentTest in @(
        'Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs'
        'Tooling/tests/FoodDiary.ArchitectureTests/SideEffectReliabilityGuardrailTests.cs'
        'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/RedisIdempotencyConcurrencyIntegrationTests.cs'
        'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/PostgresCriticalApiFlowTests.cs'
        'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationCommandHandlerTests.cs'
        'Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.WebhookCommandTests.cs'
        'Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/EmailOutboxTests.cs'
        'Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/MigrationSafetyIntegrationTests.cs'
        'Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Services/BillingGatewayTests.cs'
        'Hosts/tests/FoodDiary.Web.Api.Tests/Extensions/RateLimiterOptionsSetupTests.cs'
        'Tooling/tests/FoodDiary.ArchitectureTests/ContainerSupplyChainGuardrailTests.cs'
        'Services/MailRelay/tests/FoodDiary.MailRelay.Application.Tests/MailRelayMessageProcessorTests.cs'
        'Services/MailRelay/tests/FoodDiary.MailRelay.Presentation.Tests/MailRelayPresentationTests.cs'
        'Services/MailInbox/tests/FoodDiary.MailInbox.IntegrationTests/NpgsqlInboundMailStoreIntegrationTests.cs'
        'FoodDiary.Web.Client/src/app/services/auth.service.spec.ts'
        'FoodDiary.Web.Client/src/app/features/dashboard/api/dashboard.service.spec.ts'
    )) {
        if (Test-LlmWikiPlanFile $assessmentTest) {
            $null = $repositoryAssessmentTests.Add($assessmentTest)
        }
    }
}
Write-TestPlanTiming 'behavioral-test-discovery'
$neighborsByDirectory = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
foreach ($directTest in @($directTests)) {
    # A large .NET project may put unrelated suites in the same folder. Its
    # first four directory entries are neither deterministic nor evidence.
    if ($productionSources.Count -gt 0 -and $directTest -match '\.cs$') { continue }
    $directory = Split-Path -Parent (Join-Path $repositoryRoot $directTest)
    if (-not (Test-Path -LiteralPath $directory -PathType Container)) { continue }
    if (-not $neighborsByDirectory.ContainsKey($directory)) {
        $neighborsByDirectory[$directory] = @(Get-ChildItem -LiteralPath $directory -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -eq '.cs' -or $_.Name -match '\.(?:spec|test)\.ts$' } | Select-Object -First 4)
    }
    foreach ($neighbor in $neighborsByDirectory[$directory]) {
        $relative = $neighbor.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/')
        if ($relative -cne $directTest) { $null = $neighborTests.Add($relative) }
    }
}
$ciWorkflowChange = @($effectivePaths | Where-Object { $_.Replace('\', '/') -eq '.github/workflows/ci-tests.yml' }).Count -gt 0
$architectureTestProject = 'Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj'
$solutionArchitectureTests = @(if ('FoodDiary.slnx' -in $selectorPaths -and (Test-LlmWikiPlanFile 'FoodDiary.slnx') -and
    (Test-LlmWikiPlanFile $architectureTestProject)) {
    @(
        'Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs'
        'Tooling/tests/FoodDiary.ArchitectureTests/SolutionModuleFolderTests.cs'
    ) | Where-Object { Test-LlmWikiPlanFile $_ }
})
Add-RankedTests @($changedNodeTests) 100 'changed-test'
Add-RankedTests $changedPowerShellTests 100 'changed-test'
Add-RankedTests $solutionArchitectureTests 100 'solution-architecture-guardrail'
foreach ($sourceTest in $sourceTests) {
    $reason = if ($declaredTypeTests.Contains($sourceTest)) { 'references-changed-declared-type' }
        elseif ($scan.MemberTests.Contains($sourceTest)) { 'imports-namespace-and-calls-selected-member' }
        else { 'explicit-command-or-http-contract' }
    Add-RankedTests $sourceTest 98 $reason
}
Add-RankedTests @($declaredTypeTests | Sort-Object) 98 'references-changed-declared-type'
Add-RankedTests @($relatedNodeTests | Sort-Object) 97 'direct-node-test-owner'
Add-RankedTests @($plannedDirectoryTests | Sort-Object) 95 'planned-directory-test'
Add-RankedTests @($siblingTests | Sort-Object) 90 'direct-sibling-spec'
Add-RankedTests $relatedPowerShellTests 90 'direct-powershell-test-owner'
if ($ciWorkflowChange) {
    Add-RankedTests @('Tooling/tests/FoodDiary.ArchitectureTests/BuildWorkflowGuardrailTests.cs') 100 'ci-workflow-guardrail'
}
Add-RankedTests @($consumerTests | Sort-Object) 80 'direct-component-consumer'
$changedFrontendFeatureRoots = @($effectivePaths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/(?:src/app|projects/[^/]+/src/app)/features/[^/]+' } | ForEach-Object {
    [regex]::Match(([string]$_).Replace('\', '/'), '^FoodDiary\.Web\.Client/(?:src/app|projects/[^/]+/src/app)/features/[^/]+').Value
} | Sort-Object -Unique)
$affineDirectTests = @($directTests | Where-Object {
    $testPath = ([string]$_).Replace('\', '/')
    $testPath -notmatch '^FoodDiary\.Web\.Client/' -or
        $changedFrontendFeatureRoots.Count -eq 0 -or
        @($changedFrontendFeatureRoots | Where-Object { $testPath.StartsWith("$_/", [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
} | Sort-Object)
Add-RankedTests $affineDirectTests 90 'references-changed-symbol-in-feature-boundary'
$intentTestRank = if ($historicalHead) { 65 } else { 85 }
Add-RankedTests @($behavioralIntentTests | Sort-Object) $intentTestRank 'behavioral-intent-and-scope-affinity'
if ($repositoryAssessment) {
    Add-RankedTests @(
        'Tooling/tests/FoodDiary.ArchitectureTests/SideEffectReliabilityGuardrailTests.cs'
        'Hosts/tests/FoodDiary.Web.Api.IntegrationTests/RedisIdempotencyConcurrencyIntegrationTests.cs'
        'FoodDiary.Web.Client/src/app/services/auth.service.spec.ts'
    ) $(if ($historicalHead) { $intentTestRank } else { 90 }) 'repository-assessment-core-representative'
}
Add-RankedTests @($repositoryAssessmentTests | Sort-Object) $intentTestRank 'repository-assessment-risk-lane'
Add-RankedTests @($neighborTests | Sort-Object) 70 'neighboring-test-class'
$scopeAffinityTokens = @($effectivePaths | ForEach-Object {
    [regex]::Matches(([string]$_).ToLowerInvariant(), '[a-z0-9]+') | ForEach-Object Value
} | Where-Object { $_.Length -ge 5 -and $_ -notin @('fooddiary', 'application', 'client', 'features', 'tests', 'integration') } | Sort-Object -Unique)
$affineDownstreamTests = @($diff.focusedTests | Where-Object {
    $testPath = if ($_ -is [string]) { [string]$_ } elseif ($_.PSObject.Properties['path']) { [string]$_.path } else { '' }
    Test-PlanPathAffinity $testPath $scopeAffinityTokens
} | ForEach-Object { if ($_ -is [string]) { [string]$_ } else { [string]$_.path } })
Add-RankedTests $affineDownstreamTests 40 'downstream-context-with-path-affinity'
$selectedFocusedTests = if ($intentOnlyScope -and ($identitySessionIntent -or $databaseIntent)) {
    # Intent-only database/session planning uses the reviewed regression set.
    # Unrelated dirty-worktree component consumers and generic symbol references
    # must not displace provider-backed or authentication tests.
    @($rankedFocusedTests | Where-Object { $behavioralIntentTests.Contains([string]$_.path) } | Select-Object -First $Limit)
} else {
    @($rankedFocusedTests | Select-Object -First $Limit)
}

function Add-Scenario {
    param([string]$Id, [string]$Description, [string]$Evidence)
    if (@($scenarios | Where-Object id -eq $Id).Count -eq 0) {
        $scenarios.Add([pscustomobject]@{ id = $Id; description = $Description; evidence = $Evidence })
    }
}

$fixedParentPattern = 'Join-Path\s+\$PSScriptRoot\s+[''\"](?:\.\.[\\/])+\.\.'
$fixedParentTriggered = $fixedParentIntent
if (-not $fixedParentTriggered) {
    foreach ($path in @($effectivePaths | Where-Object { $_ -match '\.ps1$' })) {
        if ((Get-LlmWikiPlanSource $path) -match $fixedParentPattern) {
            $fixedParentTriggered = $true
            break
        }
    }
}
if ($fixedParentTriggered) {
    $tools = if ($historicalHead) {
        $pattern = 'Join-Path[[:space:]]+\$PSScriptRoot[[:space:]]+[''"](\.\.[\\/])+\.\.'
        Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -AllowedExitCode @(0, 1) -Arguments @(
            'grep', '-i', '-l', '-I', '-E', '-e', $pattern, $historicalHead, '--', ':(glob).llm-wiki/tools/*.ps1'
        ) | ForEach-Object { $_ -replace '^[a-f0-9]{40}:', '' }
    } else {
        Get-ChildItem -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/tools') -File -Filter '*.ps1' |
            ForEach-Object { $_.FullName.Substring($repositoryRoot.Length + 1).Replace('\', '/') }
    }
    foreach ($tool in $tools) {
        $lineNumber = 0
        foreach ($line in (Get-LlmWikiPlanSource $tool) -split '\r?\n') {
            $lineNumber++
            if ($line -notmatch $fixedParentPattern) { continue }
            $repositoryAntipatterns.Add([pscustomobject]@{
                id = 'fixed-parent-repository-root'
                path = $tool
                line = $lineNumber
                evidence = $line.Trim()
            })
        }
    }
    Add-Scenario 'repository-root-resolution-antipattern' 'Review every fixed-depth parent traversal in the affected tool family and replace brittle root discovery with a verified resolver.' 'Repository antipattern matches plus focused Wiki smoke'
}

if ($bugIntent) {
    Add-Scenario 'bug-diagnosis' 'Before fixing, record reproduction, expected/actual behavior, a source-backed cause hypothesis, one minimal experiment and its observed result in existing research notes or the task journal.' 'Reproduction output and current-source anchors; explicitly report an unreproduced issue'
    Add-Scenario 'regression-red-green' 'For a meaningful automated regression, observe its expected assertion failure before the fix and a passing run of the same command and unchanged test files afterward. Record why automation is unsuitable when using a manual scenario.' 'Existing evidence-run with -RegressionPhase before/after, or the original before/after logs in task notes; build/setup errors are not the expected failure'
}

if ('Backend' -in $scopes) {
    Add-Scenario 'backend-happy-path' 'Exercise the primary successful use-case path and assert durable result/state.' 'Focused unit or integration test'
    Add-Scenario 'backend-validation' 'Cover invalid, missing, and boundary inputs without performing side effects.' 'Validator/handler test'
    Add-Scenario 'backend-cancellation' 'Confirm asynchronous work propagates CancellationToken where the path performs I/O.' 'Focused test or code review'
}
if ('Api' -in $scopes) {
    Add-Scenario 'api-auth-scope' 'Verify anonymous, forbidden, and cross-user/resource access behavior as applicable.' 'Presentation/integration test'
    Add-Scenario 'api-contract' 'Verify route, request/response schema, status codes, and stable error shape.' 'Contract snapshots and API integration test'
}
if ('Database' -in $scopes -or 'performance-data-access' -in $ruleIds) {
    Add-Scenario 'persistence-query-shape' 'Exercise realistic cardinality, ordering, pagination, tracking, and provider-specific query behavior.' 'PostgreSQL integration test'
    Add-Scenario 'persistence-concurrency' 'Check duplicate, retry, idempotency, and concurrent mutation behavior when applicable.' 'Integration test'
}
if ('ef-migration' -in $ruleIds) {
    Add-Scenario 'migration-forward' 'Apply the migration from the preceding schema and verify expected objects/data.' 'Migration integration test'
    Add-Scenario 'migration-operational-safety' 'Review locks, backfill cost, null/default transition, and rollback/roll-forward strategy.' 'Recorded review evidence'
}
if ('Frontend' -in $scopes) {
    Add-Scenario 'frontend-state-matrix' 'Cover loading, success, empty, validation, permission, and error states that changed.' 'Unit/component tests'
    Add-Scenario 'frontend-interaction' 'Exercise the target user interaction and assert the rendered state transition.' 'Browser or Playwright evidence'
}
if ('frontend-component-contract' -in $ruleIds) {
    Add-Scenario 'frontend-component-contract' 'Verify selector, required/optional inputs, output payloads, defaults, and consuming templates remain compatible.' 'Component tests and consumer review'
    Add-Scenario 'frontend-accessibility' 'Verify accessible name, semantics, keyboard path, focus behavior, disabled state, and error announcement.' 'Component/browser accessibility evidence'
}
if ('shared-ui-consumer-contract' -in $ruleIds) {
    Add-Scenario 'shared-ui-consumers' 'Inspect every indexed selector consumer and verify changed required inputs, defaults, output payloads, styling hooks, and projected content.' 'Consumer graph review and representative app/admin tests'
    Add-Scenario 'shared-ui-cross-surface' 'Render representative main-app, admin, and UI-kit consumers at relevant viewport and theme combinations.' 'Browser screenshots or visual regression evidence'
}
if ('Localization' -in $scopes) {
    Add-Scenario 'localization-pair' 'Verify English/Russian key parity, interpolation, pluralization, and Cyrillic rendering.' 'i18n check and rendered evidence'
}
if ('Configuration' -in $scopes) {
    Add-Scenario 'configuration-contract' 'Verify binding, validation, safe defaults, missing/invalid values, synchronized templates, and secret redaction.' 'Options/startup tests and environment review'
}
if ('Deployment' -in $scopes -or 'deployment-rollout' -in $ruleIds) {
    Add-Scenario 'deployment-compatibility' 'Verify deployment ordering, mixed-version compatibility, readiness, post-deploy smoke checks, and data-safe rollback or roll-forward.' 'Staging or operational evidence'
}
if ('security-sensitive' -in $ruleIds) {
    Add-Scenario 'security-abuse' 'Exercise replay, enumeration, authorization scope, sensitive logging, and resource-abuse cases as applicable.' 'Focused security tests/review'
}
if ('observability-critical-flow' -in $ruleIds) {
    Add-Scenario 'observability-outcomes' 'Verify success, expected failure, unexpected failure, duration, and stable low-cardinality dimensions.' 'Telemetry test or recorded inspection'
}
if ('runtime-resilience' -in $ruleIds) {
    Add-Scenario 'runtime-resilience' 'Exercise timeout/cancellation, retry exhaustion, duplicate/replayed/out-of-order delivery, partial failure, graceful shutdown, and recovery as applicable.' 'Focused unit/integration and operational evidence'
}
if ('privacy-data-lifecycle' -in $ruleIds) {
    Add-Scenario 'privacy-lifecycle' 'Verify authorization, minimization, redaction, provider sharing, export, retention/deletion, and absence from logs/telemetry/cache where not required.' 'Focused tests and recorded privacy review'
}
if ('domain-invariant' -in $ruleIds) {
    Add-Scenario 'domain-invariant-boundaries' 'Exercise valid boundary values plus below/above, null/empty, non-finite, and illegal state transitions as applicable.' 'Focused domain unit tests'
    Add-Scenario 'domain-invariant-preservation' 'Verify every construction and mutation path preserves the aggregate/value-object invariant.' 'Domain tests and call-site review'
}
if ('persistence-model-contract' -in $ruleIds) {
    Add-Scenario 'persistence-model-contract' 'Verify table/column mapping, nullability, keys, uniqueness, relationships, delete behavior, and value conversion against the domain model.' 'Provider-backed integration test and migration review'
    Add-Scenario 'persistence-index-shape' 'Validate expected lookup/order predicates are supported by indexes without redundant or unsafe uniqueness changes.' 'Query-plan or schema review'
}
if ('backend-public-contract' -in $ruleIds) {
    Add-Scenario 'backend-contract-consumers' 'Inspect indexed production and test consumers; verify constructor/member/nullability/generic changes compile and preserve behavior.' 'Consumer graph review plus focused tests'
    Add-Scenario 'backend-contract-serialization' 'Verify JSON/message serialization names, requiredness, defaults, enum values, backward/forward compatibility, and unknown-field behavior where the contract crosses a process boundary.' 'Contract/integration tests'
    Add-Scenario 'backend-contract-rollout' 'Check mixed-version producer/consumer compatibility and deployment order for HTTP, message, and client-package contracts.' 'Compatibility and rollout review'
}
if ('architecture-drift' -in $ruleIds) {
    Add-Scenario 'architecture-dependency-drift' 'Verify every project reference is explicitly allowed, new production projects are governed, and module dependencies remain acyclic.' 'Architecture health index and architecture tests'
    Add-Scenario 'architecture-dependency-necessity' 'Confirm new references are necessary, point in the intended layer direction, and do not bypass client or abstraction boundaries.' 'Dependency and ADR review'
}
if ($databaseIntent) {
    Add-Scenario 'database-model-snapshot-sync' 'Verify the EF model, migration implementation, designer, and model snapshot describe the same indexes and filters.' 'EF pending-model check plus migration source review'
    Add-Scenario 'database-query-plan' 'Validate leading columns, ordering, partial predicates, and actual PostgreSQL index selection at realistic cardinality.' 'QueryPlanIntegrationTests with EXPLAIN ANALYZE'
    Add-Scenario 'database-production-consumer' 'Trace every proposed index back to a live production query and reject candidates supported only by unused or legacy repository abstractions.' 'Current-source consumer search plus production statistics when available'
}
if ($identitySessionIntent) {
    Add-Scenario 'session-user-scope' 'Verify listing and mutation are strictly scoped to the authenticated user without exposing whether a foreign session id exists.' 'Application, presentation, and provider-backed tests'
    Add-Scenario 'session-current-preservation' 'Require the claimed current session to be active and preserve it when revoking one or all other sessions.' 'Application guard plus PostgreSQL conditional-update test'
    Add-Scenario 'session-idempotent-revoke' 'Repeat missing, foreign, current, and already-revoked targets and preserve stable no-content semantics.' 'Focused command and endpoint tests'
    Add-Scenario 'session-concurrent-refresh-revoke' 'Race token rotation against logout and remote revoke; the final session must not remain refresh-capable.' 'Independent DbContext PostgreSQL concurrency test'
    Add-Scenario 'session-secret-minimization' 'Ensure refresh tokens, hashes, raw IP addresses, and raw User-Agent values never appear in the active-session response or telemetry.' 'Contract snapshot plus privacy review'
    Add-Scenario 'session-logout-server-revoke' 'Prove a copied refresh token cannot refresh after explicit logout while missing or invalid tokens remain idempotent.' 'Application and PostgreSQL integration tests'
    Add-Scenario 'session-legacy-access-rollout' 'Verify a claimless legacy access token refreshes and retries through the first-party client without accepting caller-supplied session ids.' 'Binder and frontend interceptor regression tests'
}
if ($repositoryAssessment) {
    Add-Scenario 'assessment-architecture' 'Check dependency rules, module cycles, composition roots, and executable-host boundaries.' 'Architecture tests plus source validation'
    Add-Scenario 'assessment-security-privacy' 'Check authentication, authorization, abuse controls, secret handling, sensitive-data boundaries, and provider sharing.' 'Critical API tests plus privacy/security source review'
    Add-Scenario 'assessment-reliability-concurrency' 'Check retries, cancellation, idempotency, duplicate delivery, concurrency, outbox recovery, and graceful shutdown.' 'Focused integration and delivery tests'
    Add-Scenario 'assessment-contracts-data' 'Check API compatibility, persistence invariants, migrations, serialization, and realistic query behavior.' 'Contract, domain, and provider-backed tests'
    Add-Scenario 'assessment-client-ci-operations' 'Check frontend auth/data flows, builds, deterministic CI gates, startup configuration, and operational readiness.' 'Frontend verification, build, and configuration tests'
    Add-Scenario 'assessment-webhook-authenticity' 'Check provider signature validation, timestamp freshness, replay handling, malformed payloads, and duplicate delivery.' 'MailRelay and billing webhook tests plus current provider configuration review'
    Add-Scenario 'assessment-migration-safety' 'Apply migrations against the supported provider and inspect locks, defaults, backfills, rollback/roll-forward, and generated-file completeness.' 'Migration safety integration test and migration source review'
    Add-Scenario 'assessment-deployment-supply-chain' 'Validate Compose syntax, Docker build inputs, pinned dependencies, secret-free manifests, and startup/readiness ordering.' 'docker compose config plus container supply-chain guardrails'
    Add-Scenario 'assessment-dependency-inventory' 'Inventory NuGet/npm manifests and lockfiles, then run current ecosystem advisory audits before concluding vulnerability status.' 'Wiki dependency inventory plus external advisory data'
}

$commands = @(@(
    @($policy.requiredChecks | ForEach-Object { [pscustomobject]@{
        id = $_.id
        command = $_.command
        source = 'policy'
        priority = $(if ($stylesheetOnly -and $_.id -eq 'frontend-verify') { 'full-regression' } else { 'required' })
        reason = $(if ($stylesheetOnly -and $_.id -eq 'frontend-verify') { 'publication-gate; local stylesheet checks and browser evidence cover iteration' } else { "triggered-policy:$($_.sourceRule)" })
    } }) +
    @($diff.recommendedChecks | ForEach-Object { [pscustomobject]@{
        id = "recommended-$((Get-LlmWikiSha256 ([string]$_)).Substring(0, 10))"
        command = $_
        source = 'context'
        priority = 'full-regression'
        reason = 'broad-change-context'
    } })
) | Sort-Object command -Unique)
if ($databaseIntent) {
    $commands += [pscustomobject]@{
        id = 'database-model-sync'; command = 'dotnet ef migrations has-pending-model-changes --project FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj --startup-project FoodDiary.Web.Api/FoodDiary.Web.Api.csproj'
        source = 'database-intent'; priority = 'required'; reason = 'ef-model-migration-snapshot-sync'; commandEvidence = 'FoodDiaryDbContextModelSnapshot.cs'
    }
    $commands += [pscustomobject]@{
        id = 'database-provider-tests'; command = 'dotnet test Platform/tests/FoodDiary.Infrastructure.IntegrationTests/FoodDiary.Infrastructure.IntegrationTests.csproj --filter "FullyQualifiedName~MigrationSafetyIntegrationTests|FullyQualifiedName~QueryPlanIntegrationTests"'
        source = 'database-intent'; priority = 'required'; reason = 'postgresql-migration-and-query-plan'; commandEvidence = 'MigrationSafetyIntegrationTests.cs; QueryPlanIntegrationTests.cs'
    }
}
if ($identitySessionIntent) {
    $commands += [pscustomobject]@{
        id = 'session-application-tests'; command = 'dotnet test Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/FoodDiary.Modules.Identity.Application.Tests.csproj --filter "FullyQualifiedName~Authentication"'
        source = 'identity-session-intent'; priority = 'required'; reason = 'session-lifecycle-use-cases'; commandEvidence = 'Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication'
    }
    $commands += [pscustomobject]@{
        id = 'session-provider-tests'; command = 'dotnet test Platform/tests/FoodDiary.Infrastructure.IntegrationTests/FoodDiary.Infrastructure.IntegrationTests.csproj --filter "FullyQualifiedName~PersistenceRepositoryCoverageIntegrationTests"'
        source = 'identity-session-intent'; priority = 'required'; reason = 'postgresql-session-races-and-scoping'; commandEvidence = 'PersistenceRepositoryCoverageIntegrationTests.cs'
    }
    $commands += [pscustomobject]@{
        id = 'session-frontend-tests'; command = 'cd FoodDiary.Web.Client && npm run test:ci:app'
        source = 'identity-session-intent'; priority = 'recommended'; reason = 'legacy-token-refresh-retry-and-session-ui'; commandEvidence = 'auth.interceptor.spec.ts; active-sessions.facade.spec.ts'
    }
}
if ($repositoryAssessment) {
    $commands += [pscustomobject]@{
        id = 'assessment-architecture'; command = 'dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj'
        source = 'repository-assessment'; priority = 'required'; reason = 'repository-wide-architecture-lane'; commandEvidence = 'Tooling/tests/FoodDiary.ArchitectureTests'
    }
    $commands += [pscustomobject]@{
        id = 'assessment-backend'; command = 'dotnet test FoodDiary.slnx'
        source = 'repository-assessment'; priority = 'recommended'; reason = 'repository-wide-backend-regression'; commandEvidence = 'FoodDiary.slnx'
    }
    $commands += [pscustomobject]@{
        id = 'assessment-frontend'; command = 'cd FoodDiary.Web.Client && npm run verify'
        source = 'repository-assessment'; priority = 'recommended'; reason = 'repository-wide-frontend-regression'; commandEvidence = 'FoodDiary.Web.Client/package.json'
    }
    $commands += [pscustomobject]@{
        id = 'assessment-migrations'; command = 'dotnet test Platform/tests/FoodDiary.Infrastructure.IntegrationTests/FoodDiary.Infrastructure.IntegrationTests.csproj'
        source = 'repository-assessment'; priority = 'required'; reason = 'repository-wide-migration-safety-lane'; commandEvidence = 'MigrationSafetyIntegrationTests.cs'
    }
    $commands += [pscustomobject]@{
        id = 'assessment-compose'; command = 'docker compose config --quiet'
        source = 'repository-assessment'; priority = 'recommended'; reason = 'repository-wide-deployment-declaration-lane'; commandEvidence = 'docker-compose.yml'
    }
    $commands += [pscustomobject]@{
        id = 'assessment-dependencies'; command = './.llm-wiki/wiki.ps1 dependencies -RepositoryWide'
        source = 'repository-assessment'; priority = 'required'; reason = 'repository-wide-dependency-inventory'; commandEvidence = 'tracked NuGet/npm manifests and lockfiles'
    }
}
foreach ($plannedTestProject in @($plannedTestProjects | Sort-Object)) {
    $commands += [pscustomobject]@{
        id = "planned-test-$([IO.Path]::GetFileNameWithoutExtension($plannedTestProject).ToLowerInvariant())"
        command = "dotnet test $plannedTestProject --no-restore"
        source = 'planned-test-project'
        priority = 'required'
        reason = 'explicit-planned-test-project'
        commandEvidence = $plannedTestProject
    }
}

$recipeMutationConfig = 'Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/stryker-config.json'
if ($recipeMutationConfig -in $selectorPaths) {
    $mutationRunner = 'scripts/ai/verify-nutrition-mutation.mjs'
    $toolManifest = Get-LlmWikiPlanSource '.config/dotnet-tools.json' | ConvertFrom-Json
    if ((Test-LlmWikiPlanFile $recipeMutationConfig) -and (Test-LlmWikiPlanFile $mutationRunner) -and
        (Get-LlmWikiRunnerProperty $toolManifest @('tools', 'dotnet-stryker', 'version'))) {
        $commands += [pscustomobject]@{
            id = 'recipe-mutation-tests'
            command = "node $mutationRunner"
            source = 'focused-test'; priority = 'required'; reason = 'owned-stryker-configuration'
            commandEvidence = "$recipeMutationConfig; $mutationRunner; .config/dotnet-tools.json"
        }
        $planWarnings.Add('Restore the repository-pinned Stryker tool with dotnet tool restore if it is missing before running the configured recipe mutation tests.')
    } else {
        $planWarnings.Add("No verified Stryker runner for '$recipeMutationConfig'. Resolve the Recipes test configuration and pinned local tool.")
    }
}

$nodeFocusedTests = @($selectedFocusedTests | Where-Object {
    $_.path -match $nodeTestPathPattern -and
        'node:test' -cin @(Get-LlmWikiNodeTestImports $_.path)
})
if ($nodeFocusedTests.Count -gt 0) {
    $testArguments = $nodeFocusedTests.path -join ' '
    $commands += [pscustomobject]@{
        id = 'focused-node'
        command = "node --test $testArguments"
        source = 'focused-test'
        priority = [string]$nodeFocusedTests[0].priority
        reason = "grouped-focused-node-tests:$($nodeFocusedTests.Count)"
        commandEvidence = "node:test imported by $($nodeFocusedTests.path -join ', ')$(if ($historicalHead) { " at $historicalHead" })"
    }
}
foreach ($powerShellTest in @($selectedFocusedTests | Where-Object { $_.path -match $powerShellTestPattern -and (Test-LlmWikiPlanFile $_.path) })) {
    $commands += [pscustomobject]@{
        id = "focused-powershell-$([IO.Path]::GetFileNameWithoutExtension($powerShellTest.path).ToLowerInvariant())"
        command = "pwsh -NoProfile -File $($powerShellTest.path)"
        source = 'focused-test'
        priority = [string]$powerShellTest.priority
        reason = 'standalone-powershell-test'
        commandEvidence = "$($powerShellTest.path)$(if ($historicalHead) { " at $historicalHead" })"
    }
}

$frontendFocusedTests = @(
    $selectedFocusedTests | ForEach-Object { if ($_.PSObject.Properties['path']) { $_.path } } |
        Where-Object { $_ -match '^FoodDiary\.Web\.Client/.+\.spec\.ts$' -and $_ -notmatch '^FoodDiary\.Web\.Client/e2e/' }
)
foreach ($browserTest in @($selectedFocusedTests | Where-Object { $_.path -match '^FoodDiary\.Web\.Client/e2e/.+\.spec\.ts$' })) {
    $revisionContext = if ($historicalHead) { " at $historicalHead" } else { '' }
    if ($null -eq $frontendScripts) {
        $planWarnings.Add("No verified Playwright test runner for '$($browserTest.path)'$revisionContext. The frontend script manifest is unavailable.")
        continue
    }
    try {
        $checks = @(Get-LlmWikiFrontendBrowserCheck -RepositoryRoot $repositoryRoot -Path $browserTest.path -Package $frontendPackage `
            -KnownTestExists:([bool]$historicalHead) -AllowLiveSuite:($browserTest.path -in $selectorPaths) -ReadSource ${function:Get-LlmWikiPlanSource})
        if ($checks.Count -eq 0) {
            $planWarnings.Add("No verified Playwright test runner for '$($browserTest.path)'$revisionContext.")
            continue
        }
        foreach ($check in $checks) {
            $check.commandEvidence += $revisionContext
            if ($check.browserGranularity -eq 'suite') {
                $planWarnings.Add("'$($browserTest.path)'$revisionContext uses an opt-in full browser suite. Its runner accepts no spec argument.")
            }
            if ($check.PSObject.Properties['browserWarning'] -and $check.browserWarning) {
                $planWarnings.Add("'$($browserTest.path)'$revisionContext. $($check.browserWarning)")
            }
            $commands += $check
        }
    } catch {
        $planWarnings.Add("No verified Playwright test runner for '$($browserTest.path)'$revisionContext. $($_.Exception.Message)")
    }
}
foreach ($frontendProjectGroup in @($frontendFocusedTests | Group-Object {
    if ($_ -match '^FoodDiary\.Web\.Client/projects/fooddiary-admin/') { 'admin' }
    elseif ($_ -match '^FoodDiary\.Web\.Client/projects/fd-ui-kit/') { 'ui-kit' }
    elseif ($_ -match '^FoodDiary\.Web\.Client/projects/fd-tour/') { 'tour' }
    elseif ($_ -match '^FoodDiary\.Web\.Client/projects/fd-webmcp/') { 'webmcp' }
    else { 'app' }
})) {
    $testPaths = @($frontendProjectGroup.Group)
    $testPath = $testPaths[0]
    $workspacePath = $testPath.Substring('FoodDiary.Web.Client/'.Length)
    $scriptAndProject = if ($workspacePath -match '^projects/fooddiary-admin/') {
        @('test:ci:admin', 'fooddiary-admin')
    } elseif ($workspacePath -match '^projects/fd-ui-kit/') {
        @('test:ci:ui-kit', 'fd-ui-kit')
    } elseif ($workspacePath -match '^projects/fd-tour/') {
        @('test:ci:tour', 'fd-tour')
    } elseif ($workspacePath -match '^projects/fd-webmcp/') {
        @('test:ci:webmcp', 'fd-webmcp')
    } else {
        @('test:ci:app', 'food-diary-web-client')
    }
    $script = $scriptAndProject[0]
    $project = $scriptAndProject[1]
    $scriptDefinition = Get-LlmWikiRunnerProperty $frontendScripts $script
    $builder = Get-LlmWikiRunnerProperty $frontendWorkspace @('projects', $project, 'architect', 'test', 'builder')
    $usesLegacyRunner = $false
    if ($historicalHead) {
        $legacyScript = Get-LlmWikiRunnerProperty $frontendScripts 'test:ci'
        if (-not $scriptDefinition -and $legacyScript -match '^ng\s+test\s+--watch=false\s*$') {
            $script = 'test:ci'
            $scriptDefinition = $legacyScript
            $usesLegacyRunner = $true
        }
    }
    if (-not $builder -or (-not $usesLegacyRunner -and $scriptDefinition -notmatch "^ng\s+test\s+$([regex]::Escape($project))(?:\s|$)")) {
        $revisionContext = if ($historicalHead) { " at $historicalHead" } else { '' }
        $planWarnings.Add("No verified Angular test runner for '$project'$revisionContext ($($testPaths -join ', ')). Inspect package.json and angular.json.")
        continue
    }
    $supportsInclude = $builder -eq '@angular/build:unit-test'
    $runnerArguments = @(
        $(if ($usesLegacyRunner) { $project })
        $(if ($supportsInclude) { $testPaths | ForEach-Object { "--include=$($_.Substring('FoodDiary.Web.Client/'.Length))" } })
    )
    $runnerEvidence = if ($supportsInclude) {
        "package.json:$script; angular.json:$project=$builder"
    } else {
        "package.json:$script; focused include unsupported by angular.json builder '$builder'"
    }
    if ($historicalHead) { $runnerEvidence += " at $historicalHead" }
    $commands += [pscustomobject]@{
        id = 'focused-frontend'
        command = if ($runnerArguments.Count -gt 0) {
            "cd FoodDiary.Web.Client && npm run $script -- $($runnerArguments -join ' ')"
        } else {
            "cd FoodDiary.Web.Client && npm run $script"
        }
        source = 'focused-test'
        priority = [string](($selectedFocusedTests | Where-Object { $_.path -in $testPaths } | Sort-Object @{ Expression = { switch ($_.priority) { 'required' { 0 } 'recommended' { 1 } default { 2 } } } } | Select-Object -First 1).priority)
        reason = "grouped-focused-tests:$($testPaths.Count)"
        commandEvidence = $runnerEvidence
    }
}
$backendFocusedProjects = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::OrdinalIgnoreCase)
$backendFocusedTests = @($selectedFocusedTests | Where-Object { $_.path -match '\.cs$' })
$historicalProjects = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$liveProjectByDirectory = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
if ($historicalHead -and $backendFocusedTests.Count -gt 0) {
    foreach ($projectGroup in @($historicalFiles | Where-Object { $_ -match '\.csproj$' } |
        Group-Object -CaseSensitive { ConvertTo-LlmWikiRepositoryPath (Split-Path -Parent $_) })) {
        $historicalProjects.Add($projectGroup.Name, $projectGroup.Group)
    }
}
foreach ($focusedTest in $backendFocusedTests) {
    if ($focusedTest.path -in $solutionArchitectureTests) { continue }
    if ($historicalHead) {
        $directory = ConvertTo-LlmWikiRepositoryPath (Split-Path -Parent $focusedTest.path)
        while (-not $historicalProjects.ContainsKey($directory) -and $directory) {
            $directory = ConvertTo-LlmWikiRepositoryPath (Split-Path -Parent $directory)
        }
        if (-not $historicalProjects.ContainsKey($directory) -or $historicalProjects[$directory].Count -ne 1) {
            $planWarnings.Add("No verified .NET test project for '$($focusedTest.path)' at $historicalHead. Resolve the owning project in that checkout.")
            continue
        }
        $projectPath = [string]$historicalProjects[$directory][0]
        if (-not $backendFocusedProjects.ContainsKey($projectPath)) { $backendFocusedProjects[$projectPath] = $focusedTest }
        continue
    }
    $directory = Split-Path -Parent (Join-Path $repositoryRoot ([string]$focusedTest.path))
    $projectPath = Find-LlmWikiNearestProject -RepositoryRoot $repositoryRoot -Directory $directory -Cache $liveProjectByDirectory
    if (-not $projectPath) {
        $planWarnings.Add("No verified .NET test project for '$($focusedTest.path)'. Resolve the owning project.")
        continue
    }
    if (-not $backendFocusedProjects.ContainsKey($projectPath)) { $backendFocusedProjects[$projectPath] = $focusedTest }
}
foreach ($focusedProject in $backendFocusedProjects.GetEnumerator()) {
    $commands += [pscustomobject]@{
        id = "focused-backend-$([IO.Path]::GetFileNameWithoutExtension($focusedProject.Key).ToLowerInvariant())"
        command = "dotnet test $($focusedProject.Key) --no-restore"
        source = 'focused-test'
        priority = [string]$focusedProject.Value.priority
        reason = 'grouped-focused-test-project'
        commandEvidence = ([string]$focusedProject.Value.path) + $(if ($historicalHead) { " at $historicalHead" })
    }
}
foreach ($solutionTest in $solutionArchitectureTests) {
    $testClass = [IO.Path]::GetFileNameWithoutExtension($solutionTest)
    $commands += [pscustomobject]@{
        id = "solution-architecture-$($testClass.ToLowerInvariant())"
        command = "dotnet test $architectureTestProject --filter FullyQualifiedName~$testClass --no-restore"
        source = 'focused-test'
        priority = 'required'
        reason = 'solution-architecture-guardrail'
        commandEvidence = "$solutionTest$(if ($historicalHead) { " at $historicalHead" })"
    }
}
if ($directConsumerProjects.Count -gt 3) {
    $commands += [pscustomobject]@{
        id = 'composition-confidence'
        command = 'dotnet build FoodDiary.slnx --no-restore'
        source = 'consumer-graph'
        priority = 'recommended'
        reason = 'grouped-transitive-composition-confidence'
        commandEvidence = "$($directConsumerProjects.Count) production projects reference changed symbols; grouped instead of listing each project build"
    }
} else {
    foreach ($consumerProject in @($directConsumerProjects | Sort-Object)) {
        $commands += [pscustomobject]@{
            id = 'compile-direct-consumer'
            command = "dotnet build $consumerProject --no-restore"
            source = 'consumer-graph'
            priority = 'required'
            reason = 'production-project-references-changed-symbol'
            commandEvidence = $consumerProject
        }
    }
}
$contractBoundaryChange = @($effectivePaths | Where-Object {
    $_ -match '^FoodDiary\.Application(?:\.Abstractions)?/.+\.cs$' -and
    $_ -match '(?:Common|Contracts|Models|Repositories)/|I[A-Z][A-Za-z0-9]+\.cs$'
}).Count -gt 0
$presentationBoundaryChange = @($effectivePaths | Where-Object { $_ -match '^FoodDiary\.Presentation\.Api/.+\.cs$' }).Count -gt 0
if ($contractBoundaryChange) {
    $commands += [pscustomobject]@{
        id = 'application-contract-tests'; command = 'dotnet test tests/FoodDiary.Application.Tests/FoodDiary.Application.Tests.csproj --no-restore'
        source = 'contract-boundary'; priority = 'required'; reason = 'application-contract-moved-or-reshaped'; commandEvidence = 'Application/Application.Abstractions contract path'
    }
    $commands += [pscustomobject]@{
        id = 'architecture-contract-tests'; command = 'dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj --no-restore'
        source = 'contract-boundary'; priority = 'required'; reason = 'assembly-and-namespace-boundary-change'; commandEvidence = 'Application/Application.Abstractions contract path'
    }
    Add-Scenario 'old-implementation-namespace-absent' 'Verify consumers no longer import the implementation namespace for contracts moved to an abstraction assembly.' 'Architecture test plus repository search for the former namespace'
    Add-Scenario 'contract-return-type-boundary' 'Verify public abstraction contracts do not expose implementation-owned types or mutable domain aggregates unintentionally.' 'Contract consumer report and architecture test'
}
if ($presentationBoundaryChange -or ($contractBoundaryChange -and @($effectivePaths | Where-Object { $_ -match 'Presentation|Http|Controller|Mappings' }).Count)) {
    $commands += [pscustomobject]@{
        id = 'presentation-contract-tests'; command = 'dotnet test Platform/tests/FoodDiary.Presentation.Api.Tests/FoodDiary.Presentation.Api.Tests.csproj --no-restore'
        source = 'contract-boundary'; priority = 'required'; reason = 'presentation-namespace-or-contract-consumer-change'; commandEvidence = 'Presentation API path or consumer'
    }
}
if ($ciWorkflowChange) {
    $otherArchitectureTests = @($selectedFocusedTests | Where-Object { $_.path -like 'Tooling/tests/FoodDiary.ArchitectureTests/*' -and $_.path -ne 'Tooling/tests/FoodDiary.ArchitectureTests/BuildWorkflowGuardrailTests.cs' })
    if ($otherArchitectureTests.Count -eq 0) {
        $commands = @($commands | Where-Object { $_.id -ne 'focused-backend-fooddiary.architecturetests' })
    }
    $commands += [pscustomobject]@{
        id = 'ci-workflow-guardrails'; command = 'dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj --filter FullyQualifiedName~BuildWorkflowGuardrailTests'
        source = 'ci-workflow'; priority = 'required'; reason = 'workflow-file-contract'; commandEvidence = '.github/workflows/ci-tests.yml'
    }
}
if ($historicalHead) {
    foreach ($check in $commands) {
        if ($check.source -in @('database-intent', 'identity-session-intent', 'repository-assessment')) { $check.priority = 'contextual' }
    }
}
$commands = @($commands | Group-Object { ([string]$_.command) -replace '\s+--no-restore\s*$', '' } | ForEach-Object {
    @($_.Group | Sort-Object @{ Expression = { switch ($_.priority) { 'required' { 0 } 'recommended' { 1 } 'contextual' { 2 } default { 3 } } } }, command | Select-Object -First 1)
} | Sort-Object command)
if ($NoBaseline) {
    $commands = @($commands | Where-Object { [string]$_.command -notmatch '(?i)\bapi-compat\b' })
}
if ($historicalHead) {
    $commands = @($commands | Where-Object {
        $command = [string]$_.command
        if ($command -match '^cd FoodDiary\.Web\.Client && npm run (?<script>[A-Za-z0-9_:-]+)(?:\s|$)' -and
            -not (Get-LlmWikiRunnerProperty $frontendScripts $Matches['script'])) {
            $planWarnings.Add("Skipped unavailable check '$command' at $historicalHead. The committed frontend script is missing.")
            return $false
        }
        if ($command -match '^dotnet\s+(?:test|build)\s+(?<target>[^\s]+\.(?:csproj|slnx?))(?:\s|$)' -and
            -not (Test-LlmWikiPlanFile $Matches['target'])) {
            $planWarnings.Add("Skipped unavailable check '$command' at $historicalHead. The committed project or solution is missing.")
            return $false
        }
        return $true
    })
}
$commandIdCounts = @{}
$commands = @($commands | ForEach-Object {
    $baseId = [string]$_.id
    if (-not $commandIdCounts.ContainsKey($baseId)) { $commandIdCounts[$baseId] = 0 }
    $commandIdCounts[$baseId]++
    if ($commandIdCounts[$baseId] -gt 1) { $_.id = "$baseId-$($commandIdCounts[$baseId])" }
    $_
})
$validReceiptsByCommand = @{}
foreach ($receipt in @($verificationReceipts | Where-Object validForCurrentState)) {
    if (-not $validReceiptsByCommand.ContainsKey([string]$receipt.normalizedCommand)) {
        $validReceiptsByCommand[[string]$receipt.normalizedCommand] = $receipt
    }
}
$executedChecksByCommand = @{}
foreach ($executedCheck in @($worktreeExecutedChecks | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })) {
    $executedChecksByCommand[(Normalize-LlmWikiVerificationCommand ([string]$executedCheck))] = $true
}
$frontendVerifyCommand = Normalize-LlmWikiVerificationCommand 'cd FoodDiary.Web.Client && npm run verify'
$frontendVerifySteps = @(
    ([string](Get-LlmWikiRunnerProperty $frontendScripts 'verify')) -split '&&' | ForEach-Object { $_.Trim() }
)
function Get-LlmWikiExplicitNodeTestFiles([string]$Command, [string]$WorkingDirectory) {
    if ($Command -cnotmatch '\Anode --test(?<files>(?: [A-Za-z0-9_./-]+\.(?:spec|test)\.[cm]?js)+)\z') { return }
    $rootPrefix = $repositoryRoot.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $testFiles = @($Matches['files'].Trim() -split ' ')
    $resolved = foreach ($file in $testFiles) {
        if ($file.StartsWith('-') -or [IO.Path]::IsPathRooted($file)) { return }
        $path = [IO.Path]::GetFullPath((Join-Path $WorkingDirectory $file))
        if (-not $path.StartsWith($rootPrefix, [StringComparison]::Ordinal)) { return }
        $path
    }
    $resolved | Sort-Object -CaseSensitive -Unique
}
function Test-LlmWikiCommandCoverage([string]$CoveringCommand, [string]$RequiredCommand) {
    if ($CoveringCommand -ceq $RequiredCommand) { return $true }
    if ($CoveringCommand.StartsWith('dotnet test ') -and $RequiredCommand.StartsWith('dotnet test ')) {
        $coveringTest = Get-LlmWikiDotNetTestSelection $CoveringCommand
        $requiredTest = Get-LlmWikiDotNetTestSelection $RequiredCommand
        return $null -ne $coveringTest -and $null -ne $requiredTest -and -not $coveringTest.filter -and
            $requiredTest.filter -and $coveringTest.project -ceq $requiredTest.project
    }
    if ($RequiredCommand.StartsWith('node --test ') -and
        $CoveringCommand -cmatch '\A(?:cd FoodDiary\.Web\.Client && npm run |npm --prefix FoodDiary\.Web\.Client run )(?<script>[a-z0-9:_-]+)\z') {
        $script = $Matches['script']
        if ((Get-LlmWikiRunnerProperty $frontendScripts "pre$script") -or (Get-LlmWikiRunnerProperty $frontendScripts "post$script")) { return $false }
        $definition = [string](Get-LlmWikiRunnerProperty $frontendScripts $script)
        $coveredFiles = @(Get-LlmWikiExplicitNodeTestFiles $definition (Join-Path $repositoryRoot 'FoodDiary.Web.Client'))
        $requiredFiles = @(Get-LlmWikiExplicitNodeTestFiles $RequiredCommand $repositoryRoot)
        return $requiredFiles.Count -gt 0 -and ($coveredFiles -join "`n") -ceq ($requiredFiles -join "`n")
    }
    return $CoveringCommand -ceq $frontendVerifyCommand -and
        $RequiredCommand -match '^cd FoodDiary\.Web\.Client && npm run (?<script>test:ci:[a-z0-9_-]+)(?:\s|$)' -and
        "npm run $($Matches['script'])" -cin $frontendVerifySteps
}
$commands = @($commands | ForEach-Object {
    $normalizedCommand = Normalize-LlmWikiVerificationCommand ([string]$_.command)
    $receipt = $validReceiptsByCommand[$normalizedCommand]
    $coveringExecutedCommand = @($executedChecksByCommand.Keys | Where-Object {
        Test-LlmWikiCommandCoverage $_ $normalizedCommand
    } | Select-Object -First 1)
    $coveringReceipt = @($validReceiptsByCommand.Keys | Where-Object {
        Test-LlmWikiCommandCoverage $_ $normalizedCommand
    } | ForEach-Object { $validReceiptsByCommand[$_] } | Select-Object -First 1)
    $executedInRequest = $coveringExecutedCommand.Count -gt 0
    if ($null -eq $receipt -and $coveringReceipt.Count -gt 0) { $receipt = $coveringReceipt[0] }
    $receiptEvidence = $null
    if ($executedInRequest) {
        $receiptEvidence = [pscustomobject]@{
            result = 'passed'
            source = $(if ($coveringExecutedCommand[0] -ceq $normalizedCommand) { 'executedChecks' } else { 'executedChecksCoverage' })
            coveredBy = [string]$coveringExecutedCommand[0]
            fingerprint = $null
        }
    } elseif ($null -ne $receipt) {
        $receiptEvidence = [pscustomobject]@{
            result = $receipt.result
            durationSeconds = $receipt.durationSeconds
            coverageScope = @($receipt.coverageScope)
            recordedAtUtc = $receipt.recordedAtUtc
            fingerprint = $receipt.fingerprint
        }
    }
    $plannedCommand = [ordered]@{
        id = $_.id
        command = $_.command
        source = $_.source
        priority = $_.priority
        reason = $_.reason
        commandEvidence = $(if ($_.PSObject.Properties['commandEvidence']) { $_.commandEvidence } else { $null })
        status = $(if ($null -eq $receipt -and -not $executedInRequest) { 'pending' } else { 'satisfied' })
        receipt = $receiptEvidence
    }
    if ($_.PSObject.Properties['browserGranularity']) { $plannedCommand['browserGranularity'] = $_.browserGranularity }
    [pscustomobject]$plannedCommand
})

$result = [pscustomobject]@{
    selectionMode = $(if ($repositoryAssessment) { 'repository-assessment' } else { 'change-focused' })
    baseline = [pscustomobject][ordered]@{
        available = -not [bool]$NoBaseline
        baseRevision = $(if ($NoBaseline) { $null } else { $BaseRef })
        headRevision = $(if ($PSBoundParameters.ContainsKey('HeadRef')) { $HeadRef } else { 'WORKTREE' })
        note = $(if ($NoBaseline) { 'Compatibility baseline was not supplied; API compatibility checks are omitted until baseRevision is provided.' } else { $null })
    }
    scopes = $scopes
    intent = $Intent
    proposedPaths = @($ProposedPath | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | Sort-Object -Unique)
    plannedTestProjects = @($plannedTestProjects | Sort-Object)
    modules = @($diff.modules | ForEach-Object { if ($_.PSObject.Properties['name']) { $_.name } } | Where-Object { $_ })
    focusedTestFiles = @($selectedFocusedTests | ForEach-Object { if ($_.PSObject.Properties['path']) { $_.path } } | Where-Object { $_ })
    focusedTestDetails = $selectedFocusedTests
    commands = @($commands)
    prerequisites = [pscustomobject][ordered]@{
        dotnetSdk = [pscustomobject]@{ required = @($commands | Where-Object { $_.command -match '^dotnet\s' -or $_.id -eq 'recipe-mutation-tests' }).Count -gt 0; detected = $detected.dotnetSdk; recovery = 'Install the repository-supported .NET SDK, then rerun commands without --no-restore on a cold checkout.' }
        nodeRuntime = [pscustomobject]@{ required = @($commands | Where-Object { $_.command -match '^(?:node|npm)\s|^cd FoodDiary\.Web\.Client && npm\s' }).Count -gt 0; detected = $detected.nodeRuntime; recovery = 'Install the repository-supported Node.js runtime before running Node or npm checks.' }
        nodeDependencies = [pscustomobject]@{ required = $repositoryAssessment; detected = $detected.nodeDependencies; recovery = 'Run npm ci in FoodDiary.Web.Client before frontend verification.' }
        dockerCompose = [pscustomobject]@{ required = $false; detected = $detected.dockerCompose; recovery = 'Install/start Docker when Compose declaration validation is part of the assessment.' }
        providerBackedTests = [pscustomobject]@{ required = $false; detected = $null; recovery = 'Provider-backed integration tests may require Docker/testcontainers and network access; report a skipped prerequisite separately from a passing test.' }
    }
    commandGroups = [pscustomobject][ordered]@{
        required = @($commands | Where-Object { $_.priority -eq 'required' -and $_.status -eq 'pending' })
        recommended = @($commands | Where-Object { $_.priority -eq 'recommended' -and $_.status -eq 'pending' })
        fullRegression = @($commands | Where-Object { $_.priority -in @('contextual', 'full-regression') -and $_.status -eq 'pending' })
        satisfied = @($commands | Where-Object status -eq 'satisfied')
    }
    scenarios = @($scenarios)
    reviewObligations = @($policy.reviewObligations)
    repositoryAntipatterns = @($repositoryAntipatterns)
    warnings = @(
        $(if (@($selectedFocusedTests).Count -eq 0 -and @($commands | Where-Object priority -in @('required', 'recommended')).Count -eq 0) { 'No focused verification was discovered; this is missing coverage evidence, not proof that no checks are needed.' })
        $(if ($NoBaseline) { 'API compatibility baseline unavailable; provide baseRevision to enable compatibility checks.' })
        $(if ($historicalHead -and $commands.Count -gt 0) { "Run historical checks in a checkout of $historicalHead." })
        $(if ($repositoryAntipatterns.Count -gt 1) { "Repeated repository antipattern found in $($repositoryAntipatterns.Count) locations; review all matches, not only the changed file." })
        $planWarnings | Sort-Object -Unique
    )
}

$resultOutput = if ($Compact) {
    [pscustomobject]@{
        compact = $true
        baseline = $result.baseline
        scopes = $result.scopes
        modules = $result.modules
        focusedTests = $result.focusedTestDetails
        commands = $result.commands
        prerequisites = $result.prerequisites
        scenarios = @($result.scenarios | Select-Object id, description)
        repositoryAntipatterns = $result.repositoryAntipatterns
        reviewObligationIds = @($result.reviewObligations | ForEach-Object { if ($_.PSObject.Properties['id']) { $_.id } } | Where-Object { $_ })
        warnings = $result.warnings
    }
} else {
    $result
}

if ($Format -eq 'Json') {
    $resultJson = $resultOutput | ConvertTo-Json -Depth 8
    # The planner can run across edits or a graph refresh. Publish only when
    # the same full workspace and graph still identify the completed MCP plan.
    if ($queryCacheEntry -and (-not $McpScopedPlan -or
        $queryCacheEntry.fingerprint -ceq (Get-LlmWikiQueryCacheEntry @cacheOptions).fingerprint)) {
        $cacheJson = $resultJson
        if ($McpScopedPlan -and -not $Compact) {
            # A later request supplies its own text, even across MCP processes.
            $resultOutput.intent = $null
            $cacheJson = $resultOutput | ConvertTo-Json -Depth 8
        }
        Write-LlmWikiQueryCache -Entry $queryCacheEntry -Content $cacheJson
    } elseif ($queryCacheEntry) {
        Write-Verbose 'Test plan skipped cache publication because the workspace or graph changed during planning.'
    }
    Write-TestPlanTiming 'rank-checks-and-serialize'
    Write-Output $resultJson
    exit 0
}

Write-Host "Test plan: $(@($result.focusedTestFiles).Count) focused file(s), $(@($result.commands).Count) command(s), $(@($result.scenarios).Count) scenario(s)."
Write-Host ''
Write-Host 'Focused test files:'
foreach ($path in $result.focusedTestFiles) { Write-Host " - $path" }
Write-Host ''
Write-Host 'Commands by obligation:'
foreach ($priority in @('required', 'recommended', 'full-regression', 'contextual')) {
    $entries = @($result.commands | Where-Object priority -eq $priority)
    if ($entries.Count -eq 0) { continue }
    Write-Host " $priority`:"
    foreach ($entry in $entries) {
        $status = if ($entry.status -eq 'satisfied') { "; satisfied $($entry.receipt.durationSeconds)s" } else { '' }
        Write-Host "  - [$($entry.source); $($entry.reason)$status] $($entry.command)"
    }
}
Write-Host ''
Write-Host 'Scenarios:'
foreach ($scenario in $result.scenarios) { Write-Host " - $($scenario.id): $($scenario.description) Evidence: $($scenario.evidence)." }
if (@($result.repositoryAntipatterns).Count -gt 0) {
    Write-Host ''
    Write-Host 'Related repository antipatterns:'
    foreach ($match in $result.repositoryAntipatterns) { Write-Host " - $($match.id): $($match.path):$($match.line)" }
}
if (@($result.warnings).Count -gt 0) {
    Write-Host ''
    Write-Host 'Warnings:'
    foreach ($warning in $result.warnings) { Write-Host " - $warning" }
}
