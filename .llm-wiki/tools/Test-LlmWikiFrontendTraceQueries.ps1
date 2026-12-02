[CmdletBinding()]
param([switch]$SkipRefresh)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$manager = Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1'
$tool = Join-Path $PSScriptRoot 'Find-LlmWikiFrontendTrace.ps1'
$repositoryRoot = (& git -C $PSScriptRoot rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($repositoryRoot)) { throw 'Unable to resolve the repository root for frontend trace parity.' }
if (-not $SkipRefresh) { $null = & $manager -Action build -Format Json }

function Invoke-FrontendTrace([string]$Query, [int]$Limit) {
    if (-not $SkipRefresh) { return (& $tool -Query $Query -Limit $Limit -Format Json | ConvertFrom-Json) }

    $stopwatch = [Diagnostics.Stopwatch]::StartNew()
    $result = & $manager -Action frontend-trace -Query $Query -Limit $Limit -SkipRefresh -Format Json | ConvertFrom-Json
    $stopwatch.Stop()
    if (-not $result.ready) { throw "Frontend trace projection is unavailable ($($result.unavailableReason))." }
    $compiledIndex = $result | Select-Object source, scannedRecords, returnedRecords, sourceHashes
    $compiledIndex | Add-Member -NotePropertyName roundTripDurationMs -NotePropertyValue $stopwatch.Elapsed.TotalMilliseconds
    $result.trace | Add-Member -NotePropertyName compiledIndex -NotePropertyValue $compiledIndex -PassThru
}

$cases = @(
    @{ Query = 'AiPhotoPreviewComponent'; Limit = 1 }
    @{ Query = 'autocomplete'; Limit = 3 }
    @{ Query = 'FrontendObservabilityService'; Limit = 1 }
    @{ Query = 'frontend trace JSON SQLite'; Limit = 3 }
    @{ Query = 'FdUiSelectComponent'; Limit = 1 }
    @{ Query = 'DashboardComponent'; Limit = 1 }
    @{ Query = 'AuthService'; Limit = 1 }
    @{ Query = 'zyxwv no frontend symbol'; Limit = 3 }
    @{ Query = 'zznosuchfrontendsymbol92841'; Limit = 3 }
)
$sqlEndToEnd = [Collections.Generic.List[double]]::new()

$sqlRoute = [Collections.Generic.List[double]]::new()
$reducedCases = 0
foreach ($case in $cases) {
    $sqlStopwatch = [Diagnostics.Stopwatch]::StartNew()
    $sqlite = Invoke-FrontendTrace $case.Query $case.Limit
    $sqlStopwatch.Stop()
    if ([string]$sqlite.compiledIndex.source -cne 'sqlite-compiled-trace') {
        throw "$($case.Query): default frontend trace route did not use SQLite."
    }
    if (@($sqlite.traces).Count -gt $case.Limit -or [string]$sqlite.query -cne $case.Query) { throw 'Frontend trace lost query identity or output bounds.' }
    if ($case.Query -eq 'zznosuchfrontendsymbol92841' -and ($sqlite.matched -or @($sqlite.traces).Count)) { throw 'Unknown frontend symbol returned unrelated traces.' }
    if ($case.Query -in @('AiPhotoPreviewComponent','FrontendObservabilityService','FdUiSelectComponent','DashboardComponent','AuthService') -and
        (-not $sqlite.matched -or $sqlite.traces[0].symbol.name -cne $case.Query)) { throw "Exact frontend symbol was not ranked first: $($case.Query)" }
    if ([int]$sqlite.compiledIndex.returnedRecords -lt [int]$sqlite.compiledIndex.scannedRecords) { $reducedCases++ }
    $sqlRoute.Add([double]$sqlite.compiledIndex.roundTripDurationMs)
    $sqlEndToEnd.Add($sqlStopwatch.Elapsed.TotalMilliseconds)
}
$clientAppPath = 'FoodDiary.Web.Client/src/app'
$adminAppPath = 'FoodDiary.Web.Client/projects/fooddiary-admin/src/app'
$clientRoot = (Invoke-FrontendTrace 'fd-root' 1).traces[0]
$adminRoot = (Invoke-FrontendTrace 'app-root' 1).traces[0]
foreach ($case in @(
    @{ Trace = $clientRoot; Selector = 'fd-root'; Path = "$clientAppPath/shell/app.ts" }
    @{ Trace = $adminRoot; Selector = 'app-root'; Path = "$adminAppPath/app.ts" }
)) {
    if ($case.Trace.symbol.path -cne $case.Path -or $case.Trace.contract.path -cne $case.Path -or
        $case.Trace.contract.selector -cne $case.Selector) {
        throw "The $($case.Selector) trace attached a contract outside its exact component source."
    }
    if (@($case.Trace.selectorConsumers | Where-Object { $_ -and $_.componentPath -cne $case.Path }).Count) {
        throw "The $($case.Selector) trace attached selector consumers from another component source."
    }
}

foreach ($case in @(
    @{ Symbol = 'WeeklyCheckInPageComponent'; Path = 'weekly-check-in'; FeatureRoutes = 'weekly-check-in/weekly-check-in.routes.ts' }
    @{ Symbol = 'ProductListPageComponent'; Path = 'products'; FeatureRoutes = 'products/product.routes.ts' }
    @{ Symbol = 'ProductAddComponent'; Path = 'products/add'; FeatureRoutes = 'products/product.routes.ts' }
)) {
    $trace = (Invoke-FrontendTrace $case.Symbol 1).traces[0]
    if (@($trace.routes).Count -ne 1 -or $trace.routes[0].path -cne $case.Path -or
        $trace.routes[0].source -cne "$clientAppPath/features/$($case.FeatureRoutes)" -or
        $trace.routes[0].routeChain[0].source -cne "$clientAppPath/app.routes.ts" -or
        $trace.routes[0].evidence -cne 'route-component') {
        throw "The $($case.Symbol) trace lost its exact lazy route and source chain or included a sibling route."
    }
}

foreach ($case in @(
    @{ Symbol = 'AdminDmarcComponent'; Paths = @('mail-dmarc') }
    @{ Symbol = 'AdminMailInboxComponent'; Paths = @('feedback', 'mail-inbox') }
)) {
    $trace = (Invoke-FrontendTrace $case.Symbol 1).traces[0]
    $actual = @($trace.routes.path | Sort-Object)
    if (($actual -join ',') -cne ($case.Paths -join ',') -or
        @($trace.routes | Where-Object {
            $_.evidence -cne 'route-component' -or $_.routeChain[0].source -cne "$adminAppPath/app.routes.ts"
        }).Count) {
        throw "The $($case.Symbol) trace mixed lazy routes from different exports: $($actual -join ', ')."
    }
}

$computedParentFixture = @'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repositoryRoot = process.argv[2];
const { createFrontendTraceSourceReader } = await import(pathToFileURL(resolve(repositoryRoot, '.llm-wiki/tools/code-graph-frontend-trace.mjs')));
const ts = createRequire(resolve(repositoryRoot, 'FoodDiary.Web.Client/package.json'))('typescript');
const appRoot = 'FoodDiary.Web.Client/src/app';
const source = `${appRoot}/app.routes.ts`;
const target = { name: 'LeafComponent', path: `${appRoot}/features/demo/leaf.ts`, role: 'Component' };
const text = `import { LeafComponent } from './features/demo/leaf';
const routes = [{ path: calculatePrefix(), children: [{ path: 'child', component: LeafComponent }] }];`;
const routes = [{ row: { recordKey: 'child' }, value: { source, path: 'child', line: 2 } }];
const reader = createFrontendTraceSourceReader(ts, (path) => path === source ? text : null, [{ value: target }], routes);
assert.deepEqual(reader.routesForSymbol(target, [target.path]), [], 'Computed route parents cannot establish an exact child route.');
'@
$computedParentFixture | & node --input-type=module - $repositoryRoot
if ($LASTEXITCODE -ne 0) { throw 'The frontend trace incorrectly resolved a route below a computed parent.' }

$weeklyTrace = (Invoke-FrontendTrace 'WeeklyCheckInPageComponent' 1).traces[0]
$weeklyFeaturePath = "$clientAppPath/features/weekly-check-in"
foreach ($case in @(
    @{ Name = 'WeeklyCheckInFacade'; Depth = 1; Path = "$weeklyFeaturePath/lib/weekly-check-in.facade.ts"; From = $weeklyTrace.symbol.path }
    @{ Name = 'WeeklyCheckInService'; Depth = 2; Path = "$weeklyFeaturePath/api/weekly-check-in.service.ts"; From = "$weeklyFeaturePath/lib/weekly-check-in.facade.ts" }
)) {
    $dependency = @($weeklyTrace.relatedSymbols | Where-Object { $_.name -ceq $case.Name -and $_.relation -ceq 'dependency' })
    if ($dependency.Count -ne 1 -or $dependency[0].depth -ne $case.Depth -or $dependency[0].path -cne $case.Path -or
        $dependency[0].fromPath -cne $case.From -or $dependency[0].evidence -cne 'relative-value-import') {
        throw "The Weekly Check-In trace lost source-resolved dependency $($case.Name)."
    }
}
if (-not @($weeklyTrace.apiCalls | Where-Object {
    $_.method -ceq 'GET' -and $_.resolvedUrlExpression -ceq '/api/v{version}/weekly-check-in' -and
        $_.path -ceq "$weeklyFeaturePath/api/weekly-check-in.service.ts"
}).Count) { throw 'The Weekly Check-In trace lost the generated API call from its exact service.' }
if (@($weeklyTrace.relatedSymbols | Where-Object { $_.name -ceq 'MeasurementSystemService' -and $_.relation -ceq 'dependency' }).Count) {
    throw 'The Weekly Check-In trace followed a non-AI import outside its owning feature.'
}

$aiTrace = (Invoke-FrontendTrace 'AiPhotoPreviewComponent' 1).traces[0]
if (-not @($aiTrace.apiCalls | Where-Object { $_.resolvedUrlExpression -ceq '/api/v{version}/ai/food/text' }).Count) {
    throw 'The AI preview trace lost its existing AI dependency and API navigation.'
}

if ($reducedCases -ne $cases.Count) {
    throw "SQLite frontend trace payload filtering reduced records for only $reducedCases/$($cases.Count) parity cases."
}
function Get-NormalizedSourceHash([string]$Path) {
    $text = [IO.File]::ReadAllText($Path).Replace("`r`n", "`n")
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
$expectedFrontendHash = Get-NormalizedSourceHash (Join-Path $repositoryRoot '.llm-wiki/generated/frontend-index.json')
$expectedContractHash = Get-NormalizedSourceHash (Join-Path $repositoryRoot '.llm-wiki/generated/frontend-contract-index.json')
$hashProbe = Invoke-FrontendTrace $cases[0].Query 1
if ([string]$hashProbe.compiledIndex.sourceHashes.frontend -cne $expectedFrontendHash -or
    [string]$hashProbe.compiledIndex.sourceHashes.frontendContract -cne $expectedContractHash) {
    throw 'SQLite frontend trace source hashes do not match the current generated indexes.'
}
$sqlRouteAverage = [Math]::Round(($sqlRoute | Measure-Object -Average).Average, 2)
$sqlEndToEndAverage = [Math]::Round(($sqlEndToEnd | Measure-Object -Average).Average, 2)
Write-Host 'LLM Wiki FrontendTrace SQLite behavior checks passed.'
