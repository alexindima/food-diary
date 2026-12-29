[CmdletBinding()]
param(
    [ValidateSet('build', 'build-plan', 'status', 'ownership-audit', 'symbol', 'consumers', 'trace', 'impact', 'relations', 'coverage', 'fingerprint', 'query', 'search', 'search-batch', 'compiled-context', 'read-index', 'security-evidence', 'backend-contract', 'frontend-contract', 'task-brief-impact', 'sensitive-data', 'frontend-runtime-owner', 'frontend-trace')]
    [string]$Action = 'status',
    [string]$Query,
    [ValidateSet('catalog', 'symbols', 'frontend', 'frontend-contract', 'backend-contract', 'architecture-health', 'domain-data', 'configuration', 'quality', 'runtime', 'sensitive-data', 'modules')]
    [string]$Index,
    [ValidateSet('modules', 'contracts', 'risks', 'tests')]
    [string]$Category = 'modules',
    [string[]]$ChangedPath,
    [string[]]$RelationKind,
    [string]$Module,
    [ValidateSet('Auto', 'Backend', 'Frontend')]
    [string]$Layer = 'Auto',
    [string]$PathPrefix,
    [string]$ExcludePathPrefix,
    [string]$RecordKind,
    [string]$InputPath,
    [ValidateSet('Context', 'ChangedPaths', 'Brief', 'TestPlan')]
    [string]$CompiledMode = 'Context',
    [switch]$IncludeFrontendFeatures,
    [switch]$IncludeTestPlanContracts,
    [switch]$PrepareTestPlan,
    [ValidateSet('all', 'contracts', 'consumers', 'production', 'tests', 'ambiguous', 'unconsumed')]
    [string]$BackendContractView = 'all',
    [ValidateSet('all', 'components', 'consumers', 'api', 'translations', 'spec-gaps')]
    [string]$FrontendContractView = 'all',
    [ValidateSet('all', 'credential', 'identity', 'health', 'financial', 'privateContent', 'logging', 'boundaries', 'external')]
    [string]$SensitiveDataView = 'all',
    [switch]$SensitiveDataFilter,
    [switch]$OnlyUnreferenced,
    [ValidateSet('Any', 'Api', 'Backend', 'Frontend', 'Database', 'Tests')]
    [string]$ChangeType = 'Any',
    [ValidateSet('Any', 'HostedService', 'Service', 'Handler', 'Controller', 'Repository', 'Component')]
    [string]$SymbolKind = 'Any',
    [ValidateRange(1, 500)]
    [int]$Limit = 50,
    [switch]$Force,
    [switch]$IfStale,
    [switch]$BackendOnlyRefresh,
    [switch]$SkipReaderBuild,
    [switch]$SkipRefresh,
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text'
)

$ErrorActionPreference = 'Stop'
if ($CompiledMode -in @('Brief', 'TestPlan') -and ($Action -ne 'compiled-context' -or $Format -ne 'Json' -or $IncludeFrontendFeatures)) {
    throw "$CompiledMode mode requires compiled-context JSON without a frontend feature catalog."
}
if (($IncludeTestPlanContracts -or $PrepareTestPlan) -and $CompiledMode -ne 'TestPlan') {
    throw 'Test plan projection options require the TestPlan compiled-context mode.'
}
$scriptPath = Join-Path $PSScriptRoot 'code-graph.mjs'
$insideReadOnlySnapshot = -not [string]::IsNullOrWhiteSpace([string]$env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT)
if ($Action -notin @('build', 'build-plan', 'status', 'ownership-audit') -and -not $SkipRefresh -and -not $insideReadOnlySnapshot) {
    $refreshArguments = @($scriptPath, 'build')
    if ($BackendOnlyRefresh) { $refreshArguments += '--skip-typescript=true' }
    if (-not $Force -and $Action -in @('symbol', 'consumers', 'trace', 'impact', 'relations', 'query', 'search', 'search-batch', 'frontend-trace')) {
        # Navigation can follow another session's completed refresh. Keep
        # maintenance and compiled-index recovery on the full validation path.
        $refreshArguments += '--reuse-current'
    }
    $refreshOutput = & node @refreshArguments
    if ($LASTEXITCODE -ne 0) { throw "Code graph incremental refresh failed with exit code $LASTEXITCODE." }
}
$arguments = @($scriptPath, $Action, "--limit=$Limit")
if (-not [string]::IsNullOrWhiteSpace($Query)) { $arguments += "--query=$Query" }
if ($Action -eq 'query') { $arguments += "--category=$Category" }
if (-not [string]::IsNullOrWhiteSpace($Module)) { $arguments += "--module=$Module" }
if ($Action -eq 'trace') { $arguments += "--layer=$Layer" }
if (-not [string]::IsNullOrWhiteSpace($PathPrefix)) { $arguments += "--path-prefix=$PathPrefix" }
if (-not [string]::IsNullOrWhiteSpace($ExcludePathPrefix)) { $arguments += "--exclude-path-prefix=$ExcludePathPrefix" }
if (-not [string]::IsNullOrWhiteSpace($RecordKind)) { $arguments += "--record-kind=$RecordKind" }
if ($OnlyUnreferenced) { $arguments += '--only-unreferenced=true' }
if ($Action -eq 'compiled-context') { $arguments += "--compiled-mode=$($CompiledMode.ToLowerInvariant() -replace 'changedpaths', 'changed-paths' -replace 'testplan', 'test-plan')" }
if ($Action -eq 'read-index') { $arguments += "--index=$Index" }
if ($IncludeFrontendFeatures) { $arguments += '--include-frontend-features=true' }
if ($IncludeTestPlanContracts) { $arguments += '--include-test-plan-contracts=true' }
if ($PrepareTestPlan) { $arguments += '--prepare-test-plan=true' }
if ($Action -eq 'backend-contract') { $arguments += "--view=$BackendContractView" }
if ($Action -eq 'frontend-contract') { $arguments += "--view=$FrontendContractView" }
if ($Action -eq 'sensitive-data') { $arguments += "--view=$SensitiveDataView" }
if ($SensitiveDataFilter) { $arguments += '--filter=true' }
if ($Action -eq 'search') { $arguments += "--change-type=$ChangeType" }
if ($Action -eq 'search-batch') {
    if ([string]::IsNullOrWhiteSpace($InputPath)) { throw 'search-batch requires -InputPath.' }
    $arguments += "--input=$([IO.Path]::GetFullPath($InputPath))"
}
if ($SymbolKind -ne 'Any') { $arguments += "--symbol-kind=$SymbolKind" }
$normalizedChangedPaths = [string[]]@($ChangedPath | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
$pathArgument = "--path=$($normalizedChangedPaths -join ';')"
# Keep large cross-module scopes off Windows' bounded native command line.
$pathsViaStdin = $pathArgument.Length -gt 12000
if ($normalizedChangedPaths.Length -gt 0) {
    $arguments += $(if ($pathsViaStdin) { '--path-stdin=true' } else { $pathArgument })
}
$normalizedRelationKinds = [string[]]@($RelationKind | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
if ($normalizedRelationKinds.Length -gt 0) { $arguments += "--kind=$($normalizedRelationKinds -join ';')" }
if ($Force) { $arguments += '--force=true' }
if ($IfStale -and $Action -eq 'build' -and -not $Force -and -not $insideReadOnlySnapshot) { $arguments += '--reuse-current' }
if ($BackendOnlyRefresh) { $arguments += '--skip-typescript=true' }
$previousOutputEncoding = $OutputEncoding
try {
    if ($pathsViaStdin) {
        $OutputEncoding = [Text.UTF8Encoding]::new($false)
        $json = (ConvertTo-Json -InputObject $normalizedChangedPaths -Compress) | & node @arguments
    } else {
        $json = & node @arguments
    }
} finally {
    $OutputEncoding = $previousOutputEncoding
}
if ($LASTEXITCODE -ne 0) { throw "Code graph action '$Action' failed with exit code $LASTEXITCODE." }
if ($Action -ne 'build' -and $Format -eq 'Json') {
    # Validate transport without materializing thousands of PowerShell objects
    # and serializing them again; the evaluation caller consumes this JSON once.
    $rawJson = $json -join [Environment]::NewLine
    $document = [System.Text.Json.JsonDocument]::Parse($rawJson)
    $document.Dispose()
    $rawJson
    return
}
$result = $json | ConvertFrom-Json
if ($Action -eq 'build' -and -not $SkipReaderBuild) {
    $readerBuild = & (Join-Path $PSScriptRoot 'Build-LlmWikiInProcessSqliteReader.ps1') -Format Json | ConvertFrom-Json
    $result | Add-Member -NotePropertyName inProcessSqliteReader -NotePropertyValue $readerBuild
}
if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 12; return }

switch ($Action) {
    'build' {
        Write-Host "Code graph: $($result.files) files, $($result.symbols) symbols; scanned=$($result.scanned), updated=$($result.updated), unchanged=$($result.unchanged), removed=$($result.removed), $($result.durationMs)ms."
        if ($result.recoveredFromCorruption) {
            Write-Host "Code graph recovery: quarantined $(@($result.quarantinedPaths).Count) corrupt cache artifact(s) and rebuilt from current sources."
        }
    }
    'build-plan' { Write-Host "Code graph build plan: reason=$($result.reason); candidates=$($result.candidateFiles); estimated=$($result.estimatedSeconds)s." }
    'status' { Write-Host "Code graph: $($result.files) files, $($result.symbols) symbols, $($result.tokens) file-token edges, $($result.typedEdges) typed edges; parser=$($result.parserVersion)." }
    'symbol' { foreach ($item in @($result.symbols)) { Write-Host "$($item.name) [$($item.kind)] $($item.path):$($item.line)" } }
    'consumers' {
        Write-Host "Code graph consumers for '$Query': $(@($result.consumers).Count)"
        foreach ($item in @($result.consumers)) { Write-Host " - $($item.path) [$($item.symbol)]" }
    }
    'trace' {
        Write-Host "Code graph trace for '$Query': $(@($result.symbols).Count) symbol(s), $(@($result.consumers).Count) consumer(s)."
        foreach ($item in @($result.candidates)) { Write-Host " - candidate [$($item.confidence), score=$($item.score)]: $($item.path):$($item.line) [$($item.name)] because $(@($item.reasons) -join '; ')" }
        foreach ($item in @($result.symbols)) { Write-Host " - symbol: $($item.path):$($item.line) [$($item.name)]" }
        foreach ($item in @($result.consumers)) {
            $relation = if ($item.PSObject.Properties['relationKind'] -and -not [string]::IsNullOrWhiteSpace([string]$item.relationKind)) { [string]$item.relationKind } else { [string]$item.source }
            Write-Host " - consumer: $($item.path) [$relation]"
        }
        foreach ($item in @($result.namespaceFilters)) {
            $status = if ([int]$item.matchedDeclarations -eq 0) { 'EMPTY' } else { "$($item.matchedDeclarations) declaration(s)" }
            Write-Host " - namespace filter: $($item.path):$($item.line) -> $($item.namespace) [$status]"
        }
    }
    'impact' {
        Write-Host "Code graph impact: $(@($result.declaredSymbols).Count) declaration(s), $(@($result.consumers).Count) consumer(s), $(@($result.references).Count) referenced declaration(s)."
        foreach ($item in @($result.consumers)) { Write-Host " - downstream: $($item.path) [$($item.symbol)]" }
        foreach ($item in @($result.references)) { Write-Host " - dependency: $($item.declarationPath) [$($item.symbol)]" }
    }
    'relations' {
        Write-Host "Code graph relations: $(@($result.relations).Count) edge(s)."
        foreach ($item in @($result.relations)) { Write-Host " - $($item.kind): $($item.path):$($item.line) -> $($item.target) [$($item.confidence)]" }
    }
    'coverage' {
        Write-Host "Code graph coverage: $($result.files) files, $($result.symbols) symbols, $($result.typedEdges) typed edges; parser=$($result.parserVersion)."
        foreach ($item in @($result.relationKinds)) { Write-Host " - $($item.kind): $($item.count) edge(s) across $($item.files) file(s)" }
        foreach ($item in @($result.legacySymbolCoverage)) { Write-Host " - shadow $($item.index): $($item.covered)/$($item.total) covered, missing=$($item.missing)" }
    }
    'fingerprint' { Write-Host "Code graph fingerprint: $($result.fingerprint) ($($result.fileCount) file(s))." }
    'query' {
        Write-Host "Code graph query [$Category] '$Query': $(@($result.records).Count) record(s)."
        foreach ($item in @($result.records)) { Write-Host " - $($item.path) [$($item.recordKey)]" }
    }
    'search' {
        Write-Host "Code graph FTS search '$Query': $(@($result.records).Count) record(s), ready=$($result.ready), indexed=$($result.indexedDocuments)."
        foreach ($item in @($result.records)) { Write-Host " - #$($item.rank) score=$($item.score): $($item.path) [$($item.recordType)]" }
    }
    'compiled-context' {
        Write-Host "Code graph compiled context: ready=$($result.ready), scanned=$($result.scannedRecords), returned=$($result.returnedRecords), SQL=$($result.durationMs)ms."
    }
    'backend-contract' {
        Write-Host "Code graph backend contracts: ready=$($result.ready), view=$($result.view), returned=$($result.returnedRecords)/$($result.scannedRecords), SQL=$($result.durationMs)ms."
    }
    'frontend-contract' {
        Write-Host "Code graph frontend contracts: ready=$($result.ready), view=$($result.view), returned=$($result.returnedRecords)/$($result.scannedRecords), SQL=$($result.durationMs)ms."
    }
    'task-brief-impact' {
        Write-Host "Code graph task-brief impact: ready=$($result.ready), returned=$($result.returnedRecords)/$($result.scannedRecords), materialized=$($result.sourceBytesMaterialized)/$($result.sourceBytesVerified) bytes, SQL=$($result.durationMs)ms."
    }
    'sensitive-data' {
        Write-Host "Code graph sensitive data: ready=$($result.ready), view=$($result.view), returned=$($result.returnedRecords)/$($result.candidateRecords), materialized=$($result.sourceBytesMaterialized)/$($result.sourceBytesVerified) bytes, SQL=$($result.durationMs)ms."
    }
    'frontend-runtime-owner' {
        Write-Host "Code graph frontend runtime owner: ready=$($result.ready), candidates=$($result.candidateRecords), returned=$($result.returnedRecords)/$($result.scannedRecords), SQL=$($result.durationMs)ms."
    }
    'frontend-trace' {
        Write-Host "Code graph frontend trace: ready=$($result.ready), candidates=$($result.candidateRecords), returned=$($result.returnedRecords)/$($result.scannedRecords), SQL=$($result.durationMs)ms."
    }
}
