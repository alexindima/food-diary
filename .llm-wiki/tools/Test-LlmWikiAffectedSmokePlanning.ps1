[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Test-LlmWikiSmokeScheduling.ps1')
if (-not $?) { throw 'Smoke scheduling regression failed.' }
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
$planner = Join-Path $PSScriptRoot 'Invoke-LlmWikiAffectedSmoke.ps1'
$auditOverlayPlan = & $planner -ChangedPath '.llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1' -Plan -Format Json | ConvertFrom-Json
foreach ($expected in @('audit-regressions', 'read-only-isolation', 'read-only-retrieval', 'sqlite-cold-checkout')) {
    if ($expected -notin $auditOverlayPlan.groups) { throw "Audit regressions replaced existing smoke coverage: $expected" }
}
$auditDependencyPlan = & $planner -ChangedPath '.llm-wiki/tools/Get-LlmWikiDependencyChanges.ps1' -Plan -Format Json | ConvertFrom-Json
foreach ($expected in @('audit-regressions', 'dependency-analysis')) {
    if ($expected -notin $auditDependencyPlan.groups) { throw "Audit regressions replaced existing smoke coverage: $expected" }
}
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
$dispatchFixture = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) -Name 'smoke-dispatch' -IndependentRepository
try {
    $dispatchTools = Join-Path $dispatchFixture '.llm-wiki/tools'
    $dispatchPolicy = Join-Path $dispatchFixture '.llm-wiki/policies'
    $null = New-Item -ItemType Directory -Path $dispatchTools, $dispatchPolicy -Force
    foreach ($name in @('Invoke-LlmWikiAffectedSmoke.ps1', 'LlmWikiGitPaths.ps1', 'Get-LlmWikiVerificationStageFingerprint.ps1')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $dispatchTools
    }
    $dispatchCatalog = Join-Path $dispatchPolicy 'affected-smoke-catalog.psd1'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../policies/affected-smoke-catalog.psd1') -Destination $dispatchCatalog
    & git -C $dispatchFixture init --quiet
    & git -C $dispatchFixture add .
    & git -C $dispatchFixture -c user.name='Wiki Tests' -c user.email='wiki@example.invalid' commit --quiet -m fixture
    if ($LASTEXITCODE -ne 0) { throw 'Unable to initialize the smoke dispatch fixture.' }
    $dispatchShell = (Get-Process -Id $PID).Path
    $fixturePlanner = Join-Path $dispatchTools 'Invoke-LlmWikiAffectedSmoke.ps1'
    foreach ($case in @('execute', 'plan', 'product-plan')) {
        $caseArguments = @('-NoLogo', '-NoProfile', '-File', $fixturePlanner, '-RequestedGroup', 'unregistered-group', '-NoCache')
        if ($case -ne 'execute') { $caseArguments += @('-Plan', '-Format', 'Json') }
        if ($case -eq 'product-plan') { $caseArguments += @('-ChangedPath', 'Modules/Users/Domain/Example.cs') }
        $caseOutput = & $dispatchShell @caseArguments 2>&1 | Out-String
        if ($LASTEXITCODE -eq 0 -or $caseOutput -notmatch 'Unknown requested smoke group') {
            throw "Unknown smoke group was accepted in '$case': $caseOutput"
        }
    }
    if (Test-Path -LiteralPath (Join-Path $dispatchFixture '.git/llm-wiki/affected-smoke-groups')) {
        throw 'Rejected smoke groups reached receipt publication.'
    }
    $mixedCase = & $planner -ChangedPath @() -RequestedGroup @('strict-shapes', 'STRICT-SHAPES') -Plan -Format Json | ConvertFrom-Json
    if (@($mixedCase.groups).Count -ne 1 -or $mixedCase.groups[0] -cne 'strict-shapes') { throw 'Requested smoke groups lost canonical identity.' }
    [IO.File]::WriteAllText($dispatchCatalog, '@{ SchemaVersion = 1; Groups = @(@{Id="unsupported-handler";Patterns=@();GraphDependent=$false}); AdditionalMatches=@(); Suppressions=@() }')
    & git -C $dispatchFixture add .
    & git -C $dispatchFixture -c user.name='Wiki Tests' -c user.email='wiki@example.invalid' commit --quiet -m unsupported-handler
    if ($LASTEXITCODE -ne 0) { throw 'Unable to prepare the unsupported smoke handler fixture.' }
    $unsupportedOutput = & $dispatchShell -NoLogo -NoProfile -File $fixturePlanner -RequestedGroup unsupported-handler -NoCache 2>&1 | Out-String
    if ($LASTEXITCODE -eq 0 -or $unsupportedOutput -notmatch 'No execution handler for smoke group') {
        throw "A catalog group without an execution handler published success: $unsupportedOutput"
    }
    if (@(Get-ChildItem -LiteralPath (Join-Path $dispatchFixture '.git/llm-wiki/affected-smoke-groups') -Filter '*.json' -ErrorAction SilentlyContinue).Count -ne 0) {
        throw 'An unsupported smoke handler published a receipt.'
    }
} finally {
    $dispatchRoot = [IO.Path]::GetFullPath($dispatchFixture)
    $dispatchParent = [IO.Path]::GetFullPath((Get-LlmWikiSmokeSandboxRoot -RepositoryRoot (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) -IndependentRepository)).TrimEnd('\', '/')
    if ([IO.Path]::GetDirectoryName($dispatchRoot) -cne $dispatchParent -or [IO.Path]::GetFileName($dispatchRoot) -notmatch '^smoke-dispatch-[a-f0-9]{32}$') { throw 'Unsafe smoke dispatch fixture cleanup.' }
    Remove-Item -LiteralPath $dispatchRoot -Recurse -Force
}
function Get-Groups([string[]]$ChangedPath) {
    $plan = & $planner -ChangedPath $ChangedPath -Plan -Format Json | ConvertFrom-Json
    @($plan.groups)
}
foreach ($name in @('AgentRegistry', 'TaskLease', 'SchedulePlan', 'OrchestrationCycle', 'DispatchWatchdog', 'WorkspaceCircuit', 'TaskDecomposition')) {
    if (@(Get-Groups ".llm-wiki/tools/Manage-LlmWiki$name.ps1") -notcontains 'facade-contract') { throw "Scheduler manager '$name' omitted its lock regression." }
}
if (@(Get-Groups '.llm-wiki/tools/Test-LlmWikiSchedulerLocks.ps1') -notcontains 'facade-contract') { throw 'Scheduler lock regression does not select its owning group.' }
foreach ($dispatchConsumer in @('Get-LlmWikiTaskAudit', 'Get-LlmWikiTaskHandoff')) {
    if (@(Get-Groups ".llm-wiki/tools/$dispatchConsumer.ps1") -notcontains 'facade-contract') {
        throw "Dispatch metrics consumer '$dispatchConsumer' omitted its reuse regression."
    }
}

$unknownGroups = @(Get-Groups '.llm-wiki/tools/Manage-LlmWikiFutureFeature.ps1')
if ($unknownGroups -notcontains 'tool-contract' -or $unknownGroups -contains 'full-tools') {
    throw 'Unknown Wiki tools must use the bounded tool-contract gate, never the monolithic full-tools fallback.'
}
$monolithGroups = @(Get-Groups '.llm-wiki/tools/Test-LlmWikiTools.ps1')
if ($monolithGroups -notcontains 'facade-contract' -or $monolithGroups -contains 'full-tools') {
    throw 'Changing audit assertions must run the inventory guard without replaying the monolithic audit locally.'
}
$learningGroups = @(Get-Groups '.llm-wiki/tools/Manage-LlmWikiLearningPromotion.ps1')
if ($learningGroups -notcontains 'knowledge-isolation' -or $learningGroups -contains 'full-tools') {
    throw 'Known learning tooling did not select its focused regression group.'
}
$evalGroups = @(Get-Groups '.llm-wiki/tools/Invoke-LlmWikiAdaptiveVerification.ps1')
if ($evalGroups -notcontains 'adaptive-evals' -or $evalGroups -contains 'adaptive-routing') {
    throw 'Adaptive eval orchestration must not replay the workflow-routing regression group.'
}
$contextEvalGroups = @(Get-Groups '.llm-wiki/evals/context-search-unseen-20260826.json')
$runtimeEvalGroups = @(Get-Groups '.llm-wiki/tools/Measure-LlmWikiRuntimeContextEvaluation.ps1')
if ($runtimeEvalGroups -notcontains 'context-search-evals' -or $runtimeEvalGroups -notcontains 'context-retrieval') {
    throw 'The runtime corpus evaluator omitted its context regressions.'
}
$frontendInventoryGroups = @(Get-Groups '.llm-wiki/tools/Test-LlmWikiFrontendSourceInventory.ps1')
if ($frontendInventoryGroups -notcontains 'index-selection') { throw 'Frontend source inventory omitted its index regressions.' }
foreach ($source in @('LlmWikiSmokeSandbox', 'Test-LlmWikiArchitectureHealthToolExclusion', 'Build-LlmWikiSymbolIndex', 'Test-LlmWikiSymbolIndexCache', 'Test-LlmWikiIndexPipelineCache')) {
    if (@(Get-Groups ".llm-wiki/tools/$source.ps1") -notcontains 'index-selection') {
        throw "Native fixture source '$source' omitted its index regressions."
    }
}
if (@(Get-Groups '.llm-wiki/tools/Test-LlmWikiTelemetryValidationReuse.ps1') -notcontains 'verification-cache') {
    throw 'Telemetry validation reuse omitted its owning regression group.'
}
foreach ($outcomeSource in @('Manage-LlmWikiModelRoutingOutcome', 'Manage-LlmWikiContextOutcome', 'Manage-LlmWikiInstructionOutcome', 'Test-LlmWikiOutcomeViews', 'LlmWikiOutcomeViewFixture')) {
    if (@(Get-Groups ".llm-wiki/tools/$outcomeSource.ps1") -notcontains 'verification-cache') {
        throw "Outcome view source '$outcomeSource' omitted its validation regression."
    }
}
foreach ($jsonSource in @('LlmWikiJson', 'Test-LlmWikiPortable')) {
    if (@(Get-Groups ".llm-wiki/tools/$jsonSource.ps1") -notcontains 'verification-cache') {
        throw "Shared JSON source '$jsonSource' omitted its portability and journal regressions."
    }
}
if ($contextEvalGroups -notcontains 'adaptive-evals' -or $contextEvalGroups -notcontains 'context-search-evals' -or $contextEvalGroups -notcontains 'context-retrieval') {
    throw 'Context-search corpora must run both adaptive evals and the SQL context regression suite.'
}
$contextRankingGroups = @(Get-Groups '.llm-wiki/policies/context-search-ranking.json')
$batchGroups = @(Get-Groups '.llm-wiki/tools/code-graph-batch.mjs')
foreach ($rankingSource in @(
    '.llm-wiki/tools/code-graph.mjs'
    'FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs'
    'FoodDiary.Development.Mcp/Wiki/SqliteFlowScopeReader.cs'
    'FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs'
    '.llm-wiki/evals/development-context-flow-coverage.json'
    '.llm-wiki/evals/development-context-cross-module.json'
    'FoodDiary.Development.Mcp/Wiki/SqliteModuleContractReader.cs'
    '.llm-wiki/tools/Test-LlmWikiDevelopmentContextEvaluation.ps1'
    'Tooling/tests/FoodDiary.Development.Mcp.Tests/SqliteWikiContextSearchTests.QueryPreparation.cs'
)) {
    $rankingGroups = @(Get-Groups $rankingSource)
    foreach ($required in @('context-search-evals', 'context-retrieval')) {
        if ($rankingGroups -notcontains $required) { throw "Ranking source '$rankingSource' omitted '$required'." }
    }
}
foreach ($ordinarySource in @('Modules/Products/Domain/Product.cs', 'FoodDiary.Development.Mcp/Wiki/UnregisteredReader.cs')) {
    if (@(Get-Groups $ordinarySource).Count -ne 0) { throw "Unregistered product source '$ordinarySource' selected Wiki smoke." }
}
foreach ($required in @('code-graph-core', 'context-search-evals', 'context-retrieval')) {
    if ($batchGroups -notcontains $required) { throw "Batch snapshot/cache changes omitted '$required'." }
}
foreach ($inventoryTool in @('LlmWikiSourceInventory', 'Test-LlmWikiSourceInventory')) {
    $inventoryGroups = @(Get-Groups ".llm-wiki/tools/$inventoryTool.ps1")
    if ($inventoryGroups -notcontains 'standalone-index-migration' -or $inventoryGroups -notcontains 'domain-data-query') { throw 'Source inventory changes omitted runtime or domain/data regressions.' }
}
foreach ($consumer in @('Manage-LlmWikiModelRouting', 'Manage-LlmWikiVerificationPlan')) {
    if (@(Get-Groups ".llm-wiki/tools/$consumer.ps1") -notcontains 'strict-shapes') { throw "Item-ID consumer lost its collection regression: $consumer" }
}
foreach ($retired in @('Test-LlmWikiModelRoutingItemIds', 'Test-LlmWikiVerificationPlanItemIds')) {
    $retiredGroups = @(Get-Groups ".llm-wiki/tools/$retired.ps1")
    if ($retiredGroups -notcontains 'strict-shapes' -or $retiredGroups -contains 'tool-contract') { throw "Retired item-ID test must select its replacement rather than require a deleted file: $retired" }
}
if (@(Get-Groups '.llm-wiki/tools/Test-LlmWikiModulePersistencePolicy.ps1') -notcontains 'change-policy') { throw 'Module persistence policy regression is no longer selected by its owning group.' }
$gitPathGroups = @(Get-Groups '.llm-wiki/tools/LlmWikiGitPaths.ps1')
if ($gitPathGroups -notcontains 'git-paths' -or $gitPathGroups -notcontains 'api-compatibility') { throw 'Git path changes must retain API baseline selection regressions.' }
if (@(Get-Groups 'FoodDiary.Web.Client/.husky/pre-push') -notcontains 'git-paths') { throw 'Pre-push changes must execute deletion/rename scope regression tests.' }
foreach ($group in @('git-paths', 'facade-contract', 'verification-cache')) {
    if (@(Get-Groups '.llm-wiki/tools/LlmWikiProcess.ps1') -notcontains $group) { throw "Process helper change did not select its owning caller regressions: $group" }
}
foreach ($poolTool in @('LlmWikiCorpusEvaluation', 'Test-LlmWikiCorpusEvaluation', 'Test-LlmWikiContextOperations', 'Test-LlmWikiContextRankingPolicy')) {
    $poolGroups = @(Get-Groups ".llm-wiki/tools/$poolTool.ps1")
    if ($poolGroups -notcontains 'context-search-evals' -or $poolGroups -notcontains 'context-retrieval' -or $poolGroups -contains 'tool-contract') {
        throw 'Corpus pool changes must select the existing complete context regression groups.'
    }
}
if ($contextRankingGroups -notcontains 'context-search-evals' -or $contextRankingGroups -notcontains 'context-retrieval') {
    throw 'Context-search ranking policy changes must invalidate the SQL context regression suite.'
}
$combinedAdaptiveGroups = @(Get-Groups @(
    '.llm-wiki/tools/Invoke-LlmWikiAdaptiveVerification.ps1'
    '.llm-wiki/tools/Get-LlmWikiDesignCheckpoint.ps1'
    '.llm-wiki/tools/Get-LlmWikiAdaptiveWorkflow.ps1'
))
foreach ($tool in @('LlmWikiBehaviorSpecification', 'LlmWikiSubstantiveReview', 'Get-LlmWikiPhaseStatus', 'Test-LlmWikiBehaviorWorkflow', 'LlmWikiAssessmentRunner', 'Test-LlmWikiFeedbackReliability')) {
    if (@(Get-Groups ".llm-wiki/tools/$tool.ps1") -notcontains 'governed-delivery') { throw "Behavior workflow regression is not selected for $tool." }
}
if ($combinedAdaptiveGroups -notcontains 'adaptive-evals' -or
    $combinedAdaptiveGroups -contains 'adaptive-routing' -or
    $combinedAdaptiveGroups -contains 'adaptive-experience') {
    throw 'Adaptive eval coverage did not collapse duplicate routing and experience groups.'
}

$parallelRunner = Join-Path $PSScriptRoot 'Invoke-LlmWikiParallelSmoke.ps1'
$wikiText = Get-Content (Join-Path $PSScriptRoot '../wiki.ps1') -Raw
$coldGuardLine = ($wikiText -split '\r?\n' | Where-Object { $_ -match '^\s*\$includesColdCheckoutGuard =' })
foreach ($case in @(
    @{ groups = @('code-graph'); expected = $false },
    @{ groups = @('sqlite-cold-checkout', 'read-only-isolation', 'read-only-retrieval'); expected = $true }
)) {
    $smokeGroups = $case.groups
    Invoke-Expression $coldGuardLine
    if ($includesColdCheckoutGuard -ne $case.expected) { throw 'Expanded cold-checkout groups lost their verification time budget.' }
}
foreach ($path in @('.llm-wiki/tools/wiki-markdown-links.mjs', '.llm-wiki/tools/code-graph-maintenance-recovery.test.mjs',
    '.llm-wiki/tools/code-graph-candidates.mjs', '.llm-wiki/tools/code-graph-candidates.test.mjs')) {
    $maintenanceGroups = @(Get-Groups $path)
    if ($maintenanceGroups -notcontains 'code-graph-core' -or $maintenanceGroups -notcontains 'trace-output') { throw "Maintenance dependency has no graph and trace coverage: $path" }
}
$parallelRunnerText = Get-Content -LiteralPath $parallelRunner -Raw
$plannerText = Get-Content -LiteralPath $planner -Raw
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$catalog = Import-PowerShellDataFile -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/policies/affected-smoke-catalog.psd1')
$facadeGroup = @($catalog.Groups | Where-Object Id -eq 'facade-contract')
if ($facadeGroup.Count -ne 1 -or -not [bool]$facadeGroup[0].GraphDependent) {
    throw 'Facade contracts must bind their retrieval, SQLite and CI dependencies, not only the facade source.'
}
$implementationPlanGroup = @($catalog.Groups | Where-Object Id -eq 'implementation-plan')
if ($implementationPlanGroup.Count -ne 1 -or -not [bool]$implementationPlanGroup[0].GraphDependent) {
    throw 'Implementation-plan smoke must prewarm the code graph before compiling task briefs and change packets.'
}
if ($plannerText -match 'elseif \(\$path -match ''\^\\\.llm-wiki') {
    throw 'Affected-smoke routing regressed to an imperative regex chain instead of the declarative catalog.'
}
$unmappedTools = @(
    Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '.llm-wiki/tools/*') -FailureMessage 'Unable to enumerate wiki tool paths for affected-smoke planning regression.' |
        Where-Object { $_ -match '\.(?:ps1|mjs)$' } |
        Where-Object {
            $toolPath = $_.Replace('\', '/')
            @($catalog.Groups | Where-Object {
                @($_.Patterns | Where-Object { $toolPath -match $_ }).Count -gt 0
            }).Count -eq 0
        }
)
if ($unmappedTools.Count -gt 0) {
    throw "Affected-smoke catalog leaves Wiki tools without a test group: $($unmappedTools -join ', ')."
}
foreach ($catalogGroup in @($catalog.Groups | Where-Object { -not $_.ContainsKey('ExpandTo') -and -not ($_.ContainsKey('Fallback') -and [bool]$_.Fallback) })) {
    if ($plannerText -notmatch "'$([regex]::Escape([string]$catalogGroup.Id))'\s*\{") {
        throw "Affected-smoke catalog group '$($catalogGroup.Id)' has no execution handler."
    }
}
if (-not $parallelRunnerText.Contains('Parallel affected smoke aggregate cache hit') -or
    -not $parallelRunnerText.Contains("-Stage 'affected smoke'")) {
    throw 'Parallel smoke does not short-circuit an unchanged complete group set with one aggregate fingerprint.'
}
foreach ($observabilityContract in @('Code graph prewarm still running', 'CodeGraphTimeoutSeconds', 'graphPlan.reason', 'Diagnostic log', 'LLM_WIKI_SMOKE_SANDBOX', 'Request-SmokeCancellation', 'changed concurrently outside owned smoke sandboxes')) {
    if (-not $parallelRunnerText.Contains($observabilityContract)) {
        throw "Parallel smoke omitted observability/isolation contract '$observabilityContract'."
    }
}
if ($parallelRunnerText -notmatch "ContainsKey\('RequestedGroup'\).*ChangedPath = @\(\)") {
    throw 'Forced smoke groups still perform an unnecessary full Git diff before planning.'
}
$fullFocusedPlan = & $parallelRunner -AllGroups -Scheduling Catalog -Plan -Format Json | ConvertFrom-Json
if (@($fullFocusedPlan.groups) -contains 'full-tools' -or @($fullFocusedPlan.groups) -contains 'tool-contract') {
    throw 'The complete focused catalog contains a fallback-only or monolithic smoke group.'
}
if ([string]$fullFocusedPlan.parallelGroups[0] -ne 'adaptive-evals') {
    throw 'The focused scheduler must start the longest adaptive eval lane first.'
}
if ([string]$fullFocusedPlan.parallelGroups[1] -ne 'code-graph-core') {
    throw 'The long code-graph lane must start in the first worker batch.'
}
foreach ($group in @('read-only-isolation', 'sqlite-cold-checkout')) {
    if (@($fullFocusedPlan.parallelGroups) -notcontains $group) { throw "Private fixture group is not parallel: $group" }
}
if (@($fullFocusedPlan.stableGraphGroups) -notcontains 'read-only-retrieval' -or @($fullFocusedPlan.groups) -contains 'read-only-guard') {
    throw 'Read-only retrieval must stay behind shared graph writers, without replaying the legacy aggregate.'
}
if (@($fullFocusedPlan.serialGroups) -notcontains 'context-retrieval' -or @($fullFocusedPlan.parallelGroups) -notcontains 'context-search-evals' -or @($fullFocusedPlan.groups) -contains 'context-bundle') {
    throw 'The context-cache SLA fixture must remain isolated from parallel smoke groups.'
}
if (@($fullFocusedPlan.stableGraphGroups) -notcontains 'trace-output') {
    throw 'Trace-output snapshot creation must not race the parallel code-graph writer.'
}
foreach ($group in @($fullFocusedPlan.stableGraphGroups)) {
    if ($group -in @($fullFocusedPlan.parallelGroups) -or $group -in @($fullFocusedPlan.serialGroups)) {
        throw "Stable graph group occurs in more than one execution batch: $group"
    }
}
if (@($fullFocusedPlan.parallelGroups).Count + @($fullFocusedPlan.serialGroups).Count + @($fullFocusedPlan.stableGraphGroups).Count -ne @($fullFocusedPlan.groups).Count) {
    throw 'Stable graph scheduling dropped a required smoke group.'
}
if (@($fullFocusedPlan.parallelGroups) -notcontains 'code-graph-core') {
    throw 'The code-graph smoke must remain in the parallel batch ahead of trace-output snapshot creation.'
}
$productGroups = @(Get-Groups 'FoodDiary.Application/Users/Example.cs')
if ($productGroups.Count -ne 0) { throw 'Product-only changes unexpectedly selected Wiki tool smoke.' }

$forcedPlan = & $planner -ChangedPath @() -RequestedGroup strict-shapes -Plan -Format Json | ConvertFrom-Json
if (@($forcedPlan.groups) -notcontains 'strict-shapes') {
    throw 'An explicitly requested focused group was lost when the changed-path collection was empty.'
}

$contextAlias = & $planner -ChangedPath @() -RequestedGroup context-bundle -Plan -Format Json | ConvertFrom-Json
if (($contextAlias.groups -join ',') -cne 'context-retrieval,context-search-evals') {
    throw 'Legacy context-bundle alias must retain both quality and isolated retrieval checks.'
}
$graphGroups = @('code-graph-core', 'trace-output')
foreach ($scope in @(@{ ChangedPath = @() }, @{ ChangedPath = @('.llm-wiki/tools/Manage-LlmWikiCodeGraph.ps1', '.llm-wiki/tools/Find-LlmWikiQualityRisk.ps1') })) {
    $graphAlias = & $planner @scope -RequestedGroup code-graph -Plan -Format Json | ConvertFrom-Json
    if (($graphAlias.groups -join ',') -cne ($graphGroups -join ',')) { throw 'Legacy code-graph alias lost graph, trace, or unique quality-risk checks.' }
}
$expectedCanonicalGroups = @((Import-PowerShellDataFile -LiteralPath (Join-Path $PSScriptRoot '../policies/affected-smoke-catalog.psd1')).Groups | Where-Object { $_.IncludeInAll -and -not $_.ContainsKey('ExpandTo') } | ForEach-Object Id | Sort-Object -Unique)
if ((($fullFocusedPlan.groups | Sort-Object) -join ',') -cne ($expectedCanonicalGroups -join ',') -or @($fullFocusedPlan.groups) -contains 'code-graph') { throw 'Full focused planning must select each registered canonical group exactly once without replaying aliases.' }
$parseErrors = $null
$plannerAst = [Management.Automation.Language.Parser]::ParseInput($plannerText, [ref]$null, [ref]$parseErrors)
if (@($parseErrors).Count -gt 0) { throw 'Affected-smoke execution handlers do not parse.' }
$executionSwitch = $plannerAst.Find({ param($node) $node -is [Management.Automation.Language.SwitchStatementAst] -and $node.Condition.Extent.Text -eq '$group' }, $true)
if ($null -eq $executionSwitch) { throw 'Affected-smoke group execution switch was not found.' }
$graphTestCalls = @(
    foreach ($clause in $executionSwitch.Clauses) {
        if ($clause.Item1.Value -notin $graphGroups) { continue }
        $clause.Item2.FindAll({ param($node) $node -is [Management.Automation.Language.StringConstantExpressionAst] -and $node.Value -match '^Test-LlmWiki.*\.ps1$' }, $true) | ForEach-Object Value
    }
)
$requiredGraphTests = @('Test-LlmWikiRoslynExtractor.ps1', 'Test-LlmWikiTypeScriptExtractor.ps1', 'Test-LlmWikiCodeGraph.ps1', 'Test-LlmWikiTraceOutput.ps1', 'Test-LlmWikiFrontendTraceQueries.ps1', 'Test-LlmWikiQualityRisk.ps1')
if ($graphTestCalls.Count -ne $requiredGraphTests.Count) { throw 'Canonical graph and trace handlers changed their frozen six-script coverage.' }
foreach ($name in $requiredGraphTests) {
    if (@($graphTestCalls | Where-Object { $_ -ceq $name }).Count -ne 1) { throw "Graph and trace regression must execute exactly once: $name" }
}
$readOnlyGroups = @('read-only-isolation', 'read-only-retrieval', 'sqlite-cold-checkout')
foreach ($scope in @(@{ ChangedPath = @() }, @{ ChangedPath = @('.llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1') })) {
    $legacyPlan = & $planner @scope -RequestedGroup read-only-guard -Plan -Format Json | ConvertFrom-Json
    if (($legacyPlan.groups -join ',') -cne ($readOnlyGroups -join ',')) { throw 'Legacy read-only group no longer selects all four regression scripts.' }
    foreach ($group in $readOnlyGroups) {
        $childPlan = & $planner @scope -RequestedGroup $group -Plan -Format Json | ConvertFrom-Json
        if (@($childPlan.groups).Count -ne 1 -or $childPlan.groups[0] -ne $group) { throw "Requested child group was dropped: $group" }
    }
}

# Exercise the actual runner with tiny subprocess workers, independently of the
# repository catalog's expensive suites. A diagnostic run must never turn a
# failed worker into an aggregate success receipt.
$failureFixtureRoot = Join-Path ([IO.Path]::GetTempPath()) "fd-wiki-smoke-failures-$([guid]::NewGuid().ToString('N'))"
$failureFixtureRoot = [IO.Path]::GetFullPath($failureFixtureRoot)
$fixtureParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\', '/')
if (-not $failureFixtureRoot.StartsWith(($fixtureParent + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Smoke failure fixture escaped its temporary parent.'
}
$originalNugetScratch = $env:NUGET_SCRATCH
$originalHttpCache = $env:NUGET_HTTP_CACHE_PATH
$originalPackages = $env:NUGET_PACKAGES
try {
    $env:NUGET_SCRATCH = $null
    $defaultScratchOutput = @(& dotnet nuget locals temp --list --force-english-output)
    if ($LASTEXITCODE -ne 0) { throw 'Unable to resolve the NuGet scratch fixture baseline.' }
    $defaultScratchEntry = @($defaultScratchOutput | Where-Object { $_ -match '^\s*(?:info\s*:\s*)?temp:\s*\S' })
    if ($defaultScratchEntry.Count -ne 1) { throw 'NuGet scratch fixture baseline is ambiguous.' }
    $defaultScratch = ($defaultScratchEntry[0] -replace '^\s*(?:info\s*:\s*)?temp:\s*', '').Trim()
    foreach ($mode in @('fail-fast', 'collect', 'success', 'success-inherited', 'parallel')) {
        $fixture = Join-Path $failureFixtureRoot $mode
        $fixtureTools = Join-Path $fixture '.llm-wiki/tools'
        $null = New-Item -ItemType Directory -Path $fixtureTools -Force
        $null = New-Item -ItemType Directory -Path (Join-Path $fixture '.llm-wiki/policies') -Force
        Copy-Item -LiteralPath $parallelRunner -Destination $fixtureTools
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LlmWikiSmokeScheduling.ps1') -Destination $fixtureTools
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LlmWikiProcess.ps1') -Destination $fixtureTools
        [IO.File]::WriteAllText((Join-Path $fixture '.llm-wiki/policies/affected-smoke-catalog.psd1'), @'
@{ Groups = @(
    @{ Id = 'first'; IncludeInAll = $true; Priority = 3; ParallelSafe = $true; GraphDependent = $false },
    @{ Id = 'following'; IncludeInAll = $true; Priority = 2; ParallelSafe = $true; GraphDependent = $false },
    @{ Id = 'serial'; IncludeInAll = $true; Priority = 1; ParallelSafe = $false; GraphDependent = $false },
    @{ Id = 'stable-a'; IncludeInAll = $true; Priority = 1; ParallelSafe = $false; StableGraphParallelSafe = $true; GraphDependent = $false },
    @{ Id = 'stable-b'; IncludeInAll = $true; Priority = 1; ParallelSafe = $false; StableGraphParallelSafe = $true; GraphDependent = $false }
) }
'@)
        [IO.File]::WriteAllText((Join-Path $fixtureTools 'LlmWikiGitPaths.ps1'), @'
function Invoke-LlmWikiGitCommand {
    param($RepositoryRoot, $Arguments, $FailureMessage)
    [pscustomobject]@{ Lines = @(if ($Arguments[0] -eq 'rev-parse') { Join-Path $RepositoryRoot 'git-state' }) }
}
'@)
        [IO.File]::WriteAllText((Join-Path $fixtureTools 'Get-LlmWikiVerificationStageFingerprint.ps1'), @'
param($Stage, $Arguments, $Format)
'fixture-fingerprint'
'@)
        [IO.File]::WriteAllText((Join-Path $fixtureTools 'Invoke-LlmWikiObservedStage.ps1'), @'
param($ToolPath, $ArgumentsPath, $StageName, $LogPath)
$fixtureRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$arguments = Get-Content -LiteralPath $ArgumentsPath -Raw | ConvertFrom-Json
$group = [string]$arguments.RequestedGroup[0]
if ($group -like 'stable-*') {
    $serialCompleted = if ($env:LLM_WIKI_SMOKE_MAX_CONCURRENCY -eq '2') {
        Test-Path -LiteralPath (Join-Path $fixtureRoot 'serial.attempt')
    } else {
        [IO.File]::ReadAllText((Join-Path $fixtureRoot 'attempts.txt')).Contains('serial')
    }
    if (-not $serialCompleted) { throw 'Stable graph reader raced an earlier mutable-state fixture.' }
    if ($env:LLM_WIKI_SMOKE_MAX_CONCURRENCY -eq '2') {
        [IO.File]::WriteAllText((Join-Path $fixtureRoot "$group.entered"), '')
        $peer = if ($group -eq 'stable-a') { 'stable-b' } else { 'stable-a' }
        $deadline = [DateTime]::UtcNow.AddSeconds(10)
        while (-not [IO.File]::Exists((Join-Path $fixtureRoot "$peer.entered"))) {
            if ([DateTime]::UtcNow -ge $deadline) { throw 'Stable graph readers did not run concurrently.' }
            Start-Sleep -Milliseconds 50
        }
    }
}
if ($env:LLM_WIKI_SMOKE_MAX_CONCURRENCY -eq '2') {
    [IO.File]::WriteAllText((Join-Path $fixtureRoot "$group.attempt"), $group)
} else {
    [IO.File]::AppendAllText((Join-Path $fixtureRoot 'attempts.txt'), $group + [Environment]::NewLine)
}
[ordered]@{
    temp = [IO.Path]::GetTempPath()
    nugetScratch = $env:NUGET_SCRATCH
    httpCache = $env:NUGET_HTTP_CACHE_PATH
    packages = $env:NUGET_PACKAGES
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $fixtureRoot "$group.environment.json")
[IO.File]::WriteAllText($LogPath, "Executed fixture group: $group")
if ($group -eq 'first' -and (Test-Path -LiteralPath (Join-Path $fixtureRoot 'fail-first'))) {
    Write-Output 'Expected fixture worker failure.'
    [Console]::Error.WriteLine('Early native stderr: причина сбоя.')
    foreach ($line in 1..20) { Write-Output "Later stdout line $line" }
    foreach ($line in 1..20) { [Console]::Error.WriteLine("Later stderr line $line") }
    exit 7
}
exit 0
'@)
        if ($mode -in @('fail-fast', 'collect')) { [IO.File]::WriteAllText((Join-Path $fixture 'fail-first'), '') }
        $env:NUGET_SCRATCH = if ($mode -eq 'success-inherited') { Join-Path $fixture 'inherited scratch' } else { $null }
        $expectedParentScratch = $env:NUGET_SCRATCH
        $expectedScratch = if ($mode -eq 'success-inherited') { $env:NUGET_SCRATCH } else { $defaultScratch }
        if ($mode -eq 'success-inherited') {
            $null = New-Item -ItemType Directory -Path $expectedScratch -Force
            [IO.File]::WriteAllText((Join-Path $expectedScratch 'shared-cache.marker'), 'preserve')
        }
        $fixtureRunner = Join-Path $fixtureTools 'Invoke-LlmWikiParallelSmoke.ps1'
        $shell = [IO.Path]::GetFullPath((Get-Process -Id $PID).Path)
        $fixtureConcurrency = if ($mode -eq 'parallel') { '2' } else { '1' }
        $runArguments = @('-NoLogo', '-NoProfile', '-File', $fixtureRunner, '-AllGroups', '-MaxConcurrency', $fixtureConcurrency)
        if ($mode -ne 'fail-fast') { $runArguments += '-CollectFailures' }
        $fixtureOutput = & $shell @runArguments 2>&1 | Out-String
        $fixtureExitCode = $LASTEXITCODE
        $attempts = @(if ($mode -eq 'parallel') {
            @(Get-ChildItem -LiteralPath $fixture -Filter '*.attempt' | ForEach-Object { [IO.File]::ReadAllText($_.FullName) })
        } else {
            if (-not (Test-Path -LiteralPath (Join-Path $fixture 'attempts.txt'))) { throw "Smoke fixture '$mode' did not start a worker: $fixtureOutput" }
            @(Get-Content -LiteralPath (Join-Path $fixture 'attempts.txt'))
        })
        $receipts = @(Get-ChildItem -LiteralPath (Join-Path $fixture 'git-state/llm-wiki/parallel-smoke') -Filter '*.json' -ErrorAction SilentlyContinue)
        $timingFiles = @(Get-ChildItem -LiteralPath (Join-Path $fixture '.artifacts/llm-wiki/parallel-smoke') -Filter '*.timings.json')
        if ($timingFiles.Count -ne 1) { throw "Smoke fixture '$mode' omitted timings: $fixtureOutput" }
        $timing = Get-Content -LiteralPath $timingFiles[0].FullName -Raw | ConvertFrom-Json
        if ($mode -in @('success', 'success-inherited', 'parallel')) {
            if ($fixtureExitCode -ne 0 -or -not $timing.completed -or $receipts.Count -ne 1 -or @($timing.failures).Count -ne 0) {
                throw "Successful diagnostic smoke lost its real success receipt: $fixtureOutput"
            }
        } else {
            if ($fixtureExitCode -eq 0 -or $timing.completed -or $receipts.Count -ne 0) {
                throw "Failed smoke fixture '$mode' incorrectly published success: $fixtureOutput"
            }
            $failedTiming = @($timing.groups | Where-Object group -eq 'first')
            if ($failedTiming.Count -ne 1 -or $failedTiming[0].exitCode -ne 7) { throw 'Worker exit code was lost from failure timings.' }
            $diagnosticRoot = $timingFiles[0].FullName -replace '\.timings\.json$', ''
            $stdoutPath = Join-Path $diagnosticRoot 'first.stdout.log'
            $stderrPath = Join-Path $diagnosticRoot 'first.stderr.log'
            if (-not (Test-Path -LiteralPath $stdoutPath) -or -not (Test-Path -LiteralPath $stderrPath) -or
                [IO.File]::ReadAllText($stdoutPath) -notmatch 'Expected fixture worker failure\.' -or
                [IO.File]::ReadAllText($stderrPath) -notmatch 'Early native stderr: причина сбоя\.' -or
                [IO.File]::ReadAllText($stderrPath) -notmatch 'Later stderr line 20') {
                throw 'Failure diagnostics lost early native output outside the console tail.'
            }
            if ($mode -eq 'collect' -and ($timing.failures[0].stdoutPath -cne $stdoutPath -or $timing.failures[0].stderrPath -cne $stderrPath)) {
                throw 'Collected failure omitted complete stream locations.'
            }
            if ($mode -eq 'collect' -and (@($timing.failures).Count -ne 1 -or -not (Test-Path -LiteralPath $timing.failures[0].logPath))) {
                throw 'Diagnostic smoke did not preserve its failure record and log.'
            }
        }
        $expectedAttempts = if ($mode -eq 'fail-fast') { 'first' } else { 'first,following,serial,stable-a,stable-b' }
        $actualAttempts = if ($mode -eq 'parallel') { ($attempts | Sort-Object) -join ',' } else { $attempts -join ',' }
        if ($actualAttempts -cne $expectedAttempts) { throw "Smoke fixture '$mode' attempted the wrong groups: $($attempts -join ',')" }
        $workerEnvironments = @($attempts | ForEach-Object { Get-Content -LiteralPath (Join-Path $fixture "$_.environment.json") -Raw | ConvertFrom-Json })
        if (@($workerEnvironments.temp | Sort-Object -Unique).Count -ne $attempts.Count) { throw 'Workers lost their independent native temporary scopes.' }
        foreach ($workerEnvironment in $workerEnvironments) {
            if ($workerEnvironment.nugetScratch -cne $expectedScratch -or
                [string]$workerEnvironment.httpCache -cne [string]$originalHttpCache -or
                [string]$workerEnvironment.packages -cne [string]$originalPackages) {
                throw 'Workers split NuGet coordination or changed the inherited package/HTTP cache.'
            }
            if ([string]$workerEnvironment.nugetScratch -like "$($workerEnvironment.temp)*") { throw 'NuGet locks were placed in an independently cleaned worker scope.' }
            if (Test-Path -LiteralPath $workerEnvironment.temp) { throw 'Owned worker temporary scopes were not cleaned.' }
        }
        if ([string]$env:NUGET_SCRATCH -cne [string]$expectedParentScratch) {
            throw 'Smoke changed its parent NuGet environment.'
        }
        if ($mode -eq 'success-inherited' -and -not (Test-Path -LiteralPath (Join-Path $expectedScratch 'shared-cache.marker'))) {
            throw 'Smoke cleaned the shared NuGet scratch directory.'
        }
    }
} finally {
    $env:NUGET_SCRATCH = $originalNugetScratch
    if (Test-Path -LiteralPath $failureFixtureRoot) {
        $resolvedFixture = (Resolve-Path -LiteralPath $failureFixtureRoot).Path
        if (-not $resolvedFixture.StartsWith(($fixtureParent + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase) -or
            [IO.Path]::GetFileName($resolvedFixture) -notmatch '^fd-wiki-smoke-failures-[a-f0-9]{32}$') {
            throw "Refusing to clean an unowned smoke failure fixture: $resolvedFixture"
        }
        Remove-Item -LiteralPath $resolvedFixture -Recurse -Force
    }
}

Write-Host 'LLM Wiki affected-smoke planning regression passed: focused routing and failure-preserving diagnostics.'
