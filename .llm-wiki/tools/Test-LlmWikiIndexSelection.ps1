[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiChangeSemantics.ps1')
$pipelinePath = Join-Path $PSScriptRoot 'Invoke-LlmWikiIndexPipeline.ps1'

function Get-IndexPlan([string[]]$ChangedPath, [switch]$RequiredOnly) {
    return (& $pipelinePath -AffectedOnly -Plan -ChangedPath $ChangedPath -RequiredOnly:$RequiredOnly) -join [Environment]::NewLine
}

function Assert-Plan([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

$conditionalScopeDiff = @'
@@ -1,4 +1,4 @@
-@if (isAdmin) {
-  <button (click)="deleteItem()">Delete</button>
-}
-<p>Content</p>
+<button (click)="deleteItem()">Delete</button>
+@if (isAdmin) {
+  <p>Content</p>
+}
'@
Assert-Plan (-not (Test-LlmWikiPresentationOnlyTemplateDiff $conditionalScopeDiff)) 'Changed conditional template scope was treated as presentation-only.'
Assert-Plan (Test-LlmWikiBookkeepingPath '.llm-wiki\generated\quality-index.json') 'Windows bookkeeping paths were not normalized.'

foreach ($path in @(
    '.llm-wiki/tools/Invoke-LlmWikiIndexPipeline.ps1',
    '.llm-wiki/tools/LlmWikiChangeSemantics.ps1',
    '.llm-wiki/tools/Test-LlmWikiTools.ps1'
)) {
    $plan = Get-IndexPlan $path
    Assert-Plan ($plan -match 'Build-LlmWikiQualityIndex.ps1' -and $plan -match 'Build-LlmWikiArchitectureHealthIndex.ps1') "Wiki tool/test path omitted self-quality closure: $path"
    Assert-Plan ($plan -notmatch 'Build-LlmWikiCatalog.ps1|Build-LlmWikiSymbolIndex.ps1|Build-LlmWikiBackendContractIndex.ps1') "Wiki tool/test path selected unrelated source indexes: $path"
}

$frontendPlan = Get-IndexPlan '.llm-wiki/tools/Build-LlmWikiFrontendIndex.ps1'
$sourceInventoryPlan = Get-IndexPlan '.llm-wiki/tools/LlmWikiSourceInventory.ps1'
Assert-Plan ($sourceInventoryPlan -match 'Build-LlmWikiRuntimeTopology.ps1' -and $sourceInventoryPlan -match 'Build-LlmWikiDomainDataIndex.ps1') 'Shared source inventory change omitted its generators.'
Assert-Plan ($sourceInventoryPlan -match 'Build-LlmWikiSensitiveDataIndex.ps1') 'Shared inventory change omitted the sensitive-data generator.'
$runtimeFingerprintPlan = Get-IndexPlan '.llm-wiki/tools/LlmWikiRuntimeTopologyFingerprint.ps1'
Assert-Plan ($runtimeFingerprintPlan -match 'Build-LlmWikiRuntimeTopology.ps1') 'Runtime fingerprint change omitted its generator.'
foreach ($documentationPath in @('docs/reports/wiki-analysis.md', 'Modules/Hydration/AGENTS.md')) {
    $documentationPlan = Get-IndexPlan $documentationPath
    Assert-Plan ($documentationPlan -match 'Build-LlmWikiCatalog.ps1') "Documentation inventory change omitted catalog: $documentationPath"
}
Assert-Plan ($frontendPlan -match 'Build-LlmWikiFrontendIndex.ps1' -and $frontendPlan -notmatch 'Build-LlmWikiArchitectureHealthIndex.ps1') 'Frontend builder dependency closure is incorrect.'

foreach ($testPath in @('FoodDiary.Web.Client/src/app/example/example.spec.ts', 'FoodDiary.Web.Client/src/app/example/example.test.ts')) {
    $frontendTestPlan = Get-IndexPlan $testPath
    foreach ($expectedTool in @('Build-LlmWikiFrontendIndex.ps1', 'Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiQualityIndex.ps1', 'Build-LlmWikiArchitectureHealthIndex.ps1')) {
        Assert-Plan ($frontendTestPlan -match [regex]::Escape($expectedTool)) "Frontend test inventory change omitted generator $expectedTool for $testPath."
    }
    Assert-Plan ($frontendTestPlan -notmatch 'Build-LlmWikiCatalog.ps1|Build-LlmWikiSymbolIndex.ps1|Build-LlmWikiBackendContractIndex.ps1|Build-LlmWikiSensitiveDataIndex.ps1') 'Frontend tests selected unrelated backend or sensitive-data indexes.'
}

$frontendLocalizationPlan = Get-IndexPlan 'FoodDiary.Web.Client/assets/i18n/en/landing.json'
Assert-Plan ($frontendLocalizationPlan -match 'Build-LlmWikiFrontendIndex.ps1') 'Frontend localization changes should update the localization-reading frontend index.'
Assert-Plan ($frontendLocalizationPlan -notmatch 'Build-LlmWikiFrontendContractIndex.ps1|Build-LlmWikiQualityIndex.ps1|Build-LlmWikiArchitectureHealthIndex.ps1') 'Frontend localization changes selected unrelated indexes.'

$csharpTestPlan = Get-IndexPlan 'Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/EmailOutboxTests.cs'
Assert-Plan ($csharpTestPlan -match 'Build-LlmWikiQualityIndex.ps1') 'C# tests should update the quality index.'
Assert-Plan ($csharpTestPlan -match 'Build-LlmWikiBackendContractIndex.ps1' -and $csharpTestPlan -match 'Build-LlmWikiArchitectureHealthIndex.ps1') 'Test references are inputs to contract edges and their dependents.'
Assert-Plan ((Get-IndexPlan 'Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/CreateMealCommandValidatorTests.cs') -match 'Build-LlmWikiModulePages.ps1') 'Module pages list tests.'
Assert-Plan ((Get-IndexPlan 'FoodDiary.Web.Client/angular.json') -match 'Build-LlmWikiCatalog.ps1') 'Angular project inventory omitted from the catalog.'
Assert-Plan ((Get-IndexPlan 'Services/MailInbox/FoodDiary.MailInbox.WebApi/MailInboxHostConfiguration.cs') -match 'Build-LlmWikiConfigurationIndex.ps1') 'An Options type may be declared in any production source.'
$scannerPlan = Get-IndexPlan '.llm-wiki/tools/LlmWikiSourceMatching.cs'
Assert-Plan ($scannerPlan -match 'Build-LlmWikiModulePages.ps1' -and $scannerPlan -match 'Build-LlmWikiQualityIndex.ps1') 'A shared scanner change should refresh all consumers.'
foreach ($unexpectedTool in @(
    'Build-LlmWikiCatalog.ps1',
    'Build-LlmWikiSymbolIndex.ps1',
    'Build-LlmWikiSensitiveDataIndex.ps1'
)) {
    Assert-Plan ($csharpTestPlan -notmatch [regex]::Escape($unexpectedTool)) "C# test-only change selected unrelated index: $unexpectedTool"
}

$changedPathFile = Join-Path (Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot) 'index-selection-staged-paths.txt'
$null = New-Item -ItemType Directory -Path (Split-Path -Parent $changedPathFile) -Force
try {
    [IO.File]::WriteAllLines($changedPathFile, @(
        'Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/EmailOutboxTests.cs',
        '.llm-wiki/generated/quality-index.json',
        '.llm-wiki/reviews/source-impact-reviews.json'
    ))
    $stagedPlan = (& $pipelinePath -AffectedOnly -Plan -ChangedPathFile $changedPathFile) -join [Environment]::NewLine
    Assert-Plan ($stagedPlan -match 'Affected path count: 1') 'Generated/review bookkeeping widened the staged path scope.'
    Assert-Plan ($stagedPlan -match 'Build-LlmWikiQualityIndex.ps1') 'ChangedPathFile did not preserve the staged test-only delta.'
    Assert-Plan ($stagedPlan -match 'Build-LlmWikiBackendContractIndex.ps1' -and $stagedPlan -notmatch 'Build-LlmWikiSymbolIndex.ps1') 'Staged tests need consumer references but do not declare production symbols.'
} finally {
    Remove-Item -LiteralPath $changedPathFile -Force -ErrorAction SilentlyContinue
}

$bookkeepingOnlyPlan = Get-IndexPlan @(
    '.llm-wiki/generated/quality-index.json',
    '.llm-wiki/reviews/source-impact-reviews.json'
)
Assert-Plan ([string]::IsNullOrWhiteSpace($bookkeepingOnlyPlan)) 'Bookkeeping-only changes created a self-sustaining index scope.'

$productionCSharpPlan = Get-IndexPlan 'FoodDiary.Infrastructure/Persistence/EmailOutbox.cs'
Assert-Plan ($productionCSharpPlan -match 'Build-LlmWikiCatalog.ps1' -and $productionCSharpPlan -match 'Build-LlmWikiSymbolIndex.ps1') 'Production C# changes lost conservative index coverage.'
Assert-Plan ($productionCSharpPlan -match 'Build-LlmWikiRuntimeTopology.ps1') 'Production C# changes must refresh runtime topology because its fingerprint covers every production C# source.'
$requiredProductionPlan = Get-IndexPlan 'FoodDiary.Infrastructure/Persistence/EmailOutbox.cs' -RequiredOnly
Assert-Plan ($requiredProductionPlan -match 'Build-LlmWikiCatalog.ps1' -and $requiredProductionPlan -match 'Build-LlmWikiBackendContractIndex.ps1') 'Required-only mode lost contract/navigation generators.'
foreach ($deferredTool in @('Build-LlmWikiQualityIndex.ps1', 'Build-LlmWikiModulePages.ps1', 'Build-LlmWikiArchitectureHealthIndex.ps1')) {
    Assert-Plan ($requiredProductionPlan -notmatch [regex]::Escape($deferredTool)) "Required-only mode retained analytical generator: $deferredTool"
}

$moduleManifestPlan = Get-IndexPlan 'docs/architecture/backend-modules.json'
foreach ($expectedTool in @('Build-LlmWikiCatalog.ps1', 'Build-LlmWikiModulePages.ps1', 'Build-LlmWikiArchitectureHealthIndex.ps1')) {
    Assert-Plan ($moduleManifestPlan -match [regex]::Escape($expectedTool)) "Backend module manifest omitted generator: $expectedTool"
}

$contractPlan = Get-IndexPlan '.llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1'
Assert-Plan ($contractPlan -match 'Build-LlmWikiFrontendContractIndex.ps1' -and $contractPlan -match 'Build-LlmWikiArchitectureHealthIndex.ps1' -and
    $contractPlan -notmatch 'Build-LlmWikiQualityIndex.ps1') 'Frontend contract builder dependency closure is incorrect.'

foreach ($extractorPath in @(
    '.llm-wiki/tools/Invoke-LlmWikiContractReferenceExtractor.ps1',
    '.llm-wiki/tools/contract-reference-extractor/Program.cs',
    '.llm-wiki/tools/contract-reference-extractor/LlmWiki.ContractReferenceExtractor.csproj'
)) {
    $extractorPlan = Get-IndexPlan $extractorPath
    Assert-Plan ($extractorPlan -match 'Build-LlmWikiBackendContractIndex.ps1' -and
        $extractorPlan -match 'Build-LlmWikiArchitectureHealthIndex.ps1' -and
        $extractorPlan -notmatch 'Build-LlmWikiCatalog.ps1|Build-LlmWikiSymbolIndex.ps1|Build-LlmWikiSensitiveDataIndex.ps1') `
        "Contract-reference extractor selected an incorrect index closure: $extractorPath"
}

$symbolPlan = Get-IndexPlan '.llm-wiki/tools/Build-LlmWikiSymbolIndex.ps1'
foreach ($expectedTool in @(
    'Build-LlmWikiSymbolIndex.ps1',
    'Build-LlmWikiBackendContractIndex.ps1',
    'Build-LlmWikiQualityIndex.ps1',
    'Build-LlmWikiArchitectureHealthIndex.ps1'
)) {
    Assert-Plan ($symbolPlan -match [regex]::Escape($expectedTool)) "Symbol builder omitted dependent tool: $expectedTool"
}

$sharedJsonPlan = Get-IndexPlan '.llm-wiki/tools/LlmWikiJson.ps1'
Assert-Plan ([regex]::Matches($sharedJsonPlan, 'Build-LlmWiki').Count -eq 12) 'Shared JSON helper did not select all indexes.'

# A slow first task waits for the third task to release it. With a two-slot
# batch barrier the third task cannot start; a refilling pool completes safely.
$pipelineAst = [Management.Automation.Language.Parser]::ParseFile($pipelinePath, [ref]$null, [ref]$null)
$poolFunction = $pipelineAst.Find({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Invoke-PipelineBatch'
}, $false)
. ([scriptblock]::Create($poolFunction.Extent.Text))
$poolRoot = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'index-worker-pool'
try {
    [IO.File]::WriteAllText((Join-Path $poolRoot 'first.ps1'), @'
$deadline = [DateTime]::UtcNow.AddSeconds(15)
while (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'released'))) {
    if ([DateTime]::UtcNow -gt $deadline) { exit 2 }
    Start-Sleep -Milliseconds 25
}
'@)
    [IO.File]::WriteAllText((Join-Path $poolRoot 'second.ps1'), 'exit 0')
    [IO.File]::WriteAllText((Join-Path $poolRoot 'third.ps1'), "[IO.File]::WriteAllText((Join-Path `$PSScriptRoot 'released'), 'ready')")
    $toolsRoot = $poolRoot
    $shellPath = (Get-Process -Id $PID).Path
    $MaxConcurrency = 2
    $ToolTimeoutSeconds = 30
    $ReuseUnchangedChecks = $false
    $DeferPossiblyConcurrentStale = $false
    $script:completedToolTimings = [Collections.Generic.List[object]]::new()
    Invoke-PipelineBatch -StageName 'fixture' -ToolNames @('first.ps1', 'second.ps1', 'third.ps1') -CheckMode $false
    Assert-Plan ($script:completedToolTimings.Count -eq 3) 'The index worker pool did not refill a free slot.'
} finally {
    Remove-Item -LiteralPath $poolRoot -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host 'LLM Wiki index-selection and worker-pool regressions passed.'
