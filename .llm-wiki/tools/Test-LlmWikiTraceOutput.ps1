[CmdletBinding()]
param([switch]$SourceScopeOnly)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$scopeFixture = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'trace-source-scope'
try {
    $fixtureRepository = Join-Path $scopeFixture '.artifacts/repository'
    $fixtureTools = Join-Path $fixtureRepository '.llm-wiki/tools'
    $null = New-Item -ItemType Directory -Path $fixtureTools -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Find-LlmWikiTrace.ps1') -Destination (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1')
    $handlerSource = 'public sealed class TraceScopeCommandHandler(ITraceRepository repository) : ICommandHandler<TraceScopeCommand, string> {}'
    [IO.File]::WriteAllText((Join-Path $fixtureRepository 'Handler.cs'), $handlerSource, [Text.UTF8Encoding]::new($false))
    foreach ($excluded in @('.artifacts', 'bin', 'obj', 'TestResults', 'Migrations')) {
        $excludedDirectory = Join-Path $fixtureRepository $excluded
        $null = New-Item -ItemType Directory -Path $excludedDirectory -Force
        [IO.File]::WriteAllText((Join-Path $excludedDirectory 'Excluded.cs'), $handlerSource.Replace('TraceScopeCommandHandler', 'ExcludedTraceScopeCommandHandler'), [Text.UTF8Encoding]::new($false))
    }
    $traceOutput = @(& (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1') -Query TraceScope -Format Json)
    $traces = @($traceOutput | ConvertFrom-Json)
    if ($traces.Count -ne 1 -or $null -eq $traces[0] -or -not $traces[0].PSObject.Properties['handler'] -or
        $traces[0].handler.name -ne 'TraceScopeCommandHandler' -or $traces[0].handler.path -ne 'Handler.cs') {
        throw 'Trace source scan must keep a repository under .artifacts while pruning excluded descendants.'
    }
    if ($null -ne $traces[0].requestDefinition -or @($traces[0].impact.paths).Count -ne 1 -or
        $traces[0].impact.paths[0] -ne 'Handler.cs') {
        throw 'Trace without a request declaration must retain the handler without inventing a request impact path.'
    }
    [IO.File]::WriteAllText((Join-Path $fixtureRepository 'Command.cs'), 'public sealed record TraceScopeCommand : ICommand<string>;', [Text.UTF8Encoding]::new($false))
    $declaredTrace = & (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1') -Query TraceScope -Format Json | ConvertFrom-Json
    if ($declaredTrace.requestDefinition.path -ne 'Command.cs' -or $declaredTrace.requestDefinition.line -ne 1 -or
        (@($declaredTrace.impact.paths) -join ',') -ne 'Command.cs,Handler.cs' -or @($declaredTrace.directConsumers).Count -ne 0) {
        throw 'Trace must include a resolved request declaration in impact paths without treating it as a consumer.'
    }
    $repositories = @'
public interface ITraceRepository {}
public interface ISecondaryTracePort {}
public interface ITraceStore {}
public sealed class TraceRepository(ITraceStore store) :
    ISecondaryTracePort,
    ITraceRepository {}
public sealed class TraceStore : ITraceStore {}
public abstract class AbstractTraceRepository : ITraceRepository {}
'@
    [IO.File]::WriteAllText((Join-Path $fixtureRepository 'Repositories.cs'), $repositories, [Text.UTF8Encoding]::new($false))
    $testSupport = Join-Path $fixtureRepository 'Tooling/FoodDiary.Testing'
    $null = New-Item -ItemType Directory -Path $testSupport -Force
    [IO.File]::WriteAllText((Join-Path $testSupport 'TestTraceRepository.cs'), 'public sealed class TestTraceRepository : ITraceRepository {}', [Text.UTF8Encoding]::new($false))
    $repositoryTrace = & (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1') -Query TraceScope -Format Json | ConvertFrom-Json
    if ((@($repositoryTrace.implementations.implementation) -join ',') -ne 'TraceRepository' -or
        @($repositoryTrace.unresolvedDependencies) -contains 'ITraceRepository') {
        throw 'Semantic trace must resolve a later multiline interface to its concrete production implementation only.'
    }
    $storeTrace = @($repositoryTrace.nestedDependencies | Where-Object contract -eq 'ITraceStore')
    if ($storeTrace.Count -ne 1 -or (@($storeTrace[0].implementations.implementation) -join ',') -ne 'TraceStore') {
        throw 'Semantic trace must retain the concrete nested implementation after resolving the multiline interface.'
    }
    $loginHandlers = @'
public sealed record LoginCommand : ICommand<string>;
public sealed class LoginCommandHandler : ICommandHandler<LoginCommand, string> {}
public sealed record GoogleLoginCommand : ICommand<string>;
public sealed class GoogleLoginCommandHandler : ICommandHandler<GoogleLoginCommand, string> {}
'@
    [IO.File]::WriteAllText((Join-Path $fixtureRepository 'LoginHandlers.cs'), $loginHandlers, [Text.UTF8Encoding]::new($false))
    $loginTrace = & (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1') -Query LoginCommand -Limit 1 -Format Json | ConvertFrom-Json
    if ($loginTrace.handler.name -cne 'LoginCommandHandler') { throw 'An exact request name must outrank a longer symbol containing it.' }

    $identityFiles = [ordered]@{
        'Admin/DismissRequest.cs' = "namespace Admin.App;`npublic sealed record DismissRequest : ICommand<string>;"
        'Admin/DismissHandler.cs' = "namespace Admin.App;`npublic sealed class DismissHandler : ICommandHandler<DismissRequest, string> {}"
        'Owner/DismissRequest.cs' = "namespace Reports.Contracts;`npublic sealed record DismissRequest : ICommand<string>;"
        'Owner/DismissHandler.cs' = "using Reports.Contracts;`nnamespace Reports.App;`npublic sealed class DismissHandler : ICommandHandler<DismissRequest, string> {}"
        'Unknown/DismissHandler.cs' = "namespace Unknown.App;`npublic sealed class DismissHandler : ICommandHandler<DismissRequest, string> {}"
        'tests/AdminTests.cs' = "using Admin.App;`npublic sealed class AdminTests { DismissRequest request; }"
        'tests/OwnerTests.cs' = "using OwnerRequest = Reports.Contracts.DismissRequest;`npublic sealed class OwnerTests { OwnerRequest request; }"
        'tests/UnknownTests.cs' = 'public sealed class UnknownTests { DismissRequest request; }'
    }
    foreach ($entry in $identityFiles.GetEnumerator()) {
        $relativePath = Join-Path $fixtureRepository $entry.Key
        $null = New-Item -ItemType Directory -Path (Split-Path -Parent $relativePath) -Force
        [IO.File]::WriteAllText($relativePath, $entry.Value, [Text.UTF8Encoding]::new($false))
    }
    $identityTrace = @(& (Join-Path $fixtureTools 'Find-LlmWikiTrace.ps1') -Query DismissRequest -Format Json | ConvertFrom-Json)
    $adminTrace = @($identityTrace | Where-Object { $_.handler.path -eq 'Admin/DismissHandler.cs' })[0]
    $ownerTrace = @($identityTrace | Where-Object { $_.handler.path -eq 'Owner/DismissHandler.cs' })[0]
    $unknownTrace = @($identityTrace | Where-Object { $_.handler.path -eq 'Unknown/DismissHandler.cs' })[0]
    if ($adminTrace.requestDefinition.path -ne 'Admin/DismissRequest.cs' -or ($adminTrace.tests.path -join ',') -ne 'tests/AdminTests.cs' -or
        $ownerTrace.requestDefinition.path -ne 'Owner/DismissRequest.cs' -or ($ownerTrace.tests.path -join ',') -ne 'tests/OwnerTests.cs') {
        throw 'Trace must distinguish same-named request declarations and their actual test references.'
    }
    if ($null -ne $unknownTrace.requestDefinition -or $unknownTrace.requestResolution -ne 'ambiguous' -or
        @($unknownTrace.requestDefinitionCandidates).Count -ne 2 -or @($unknownTrace.tests).Count -ne 0) {
        throw 'A request with no known namespace/import binding must report ambiguity without assigning lexical tests.'
    }
} finally {
    $resolvedFixture = [IO.Path]::GetFullPath($scopeFixture)
    $fixtureParent = [IO.Path]::GetFullPath((Get-LlmWikiSmokeSandboxRoot -RepositoryRoot $repositoryRoot)).TrimEnd('\', '/')
    if ([IO.Path]::GetDirectoryName($resolvedFixture) -cne $fixtureParent -or
        [IO.Path]::GetFileName($resolvedFixture) -notmatch '^trace-source-scope-[a-f0-9]{32}$') { throw 'Unsafe trace scope fixture cleanup.' }
    Remove-Item -LiteralPath $resolvedFixture -Recurse -Force
}
Write-Host 'Trace source-scope regression passed.'
if ($SourceScopeOnly) { return }
& node (Join-Path $PSScriptRoot 'Test-LlmWikiTraceScope.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Trace scope unit regression failed.' }
$frontendTraceScript = Join-Path $PSScriptRoot 'Find-LlmWikiFrontendTrace.ps1'
$backendTraceScript = Join-Path $PSScriptRoot 'Find-LlmWikiTrace.ps1'
$backendGraph = & (Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1') -Action trace -Query StartFasting -Layer Backend -Format Json | ConvertFrom-Json
$backendMatches = @($backendGraph.symbols) + @($backendGraph.candidates)
if (@($backendMatches | Where-Object { $_.language -eq 'typescript' }).Count -gt 0 -or
    @($backendMatches | Where-Object { $_.path -match 'StartFastingCommand' }).Count -eq 0) {
    throw 'Backend trace must not stop at identically named frontend methods.'
}
$fasting = & $backendTraceScript -Query StartFasting -Format Json | ConvertFrom-Json
if ($fasting.handler.name -ne 'StartFastingCommandHandler' -or
    @($fasting.presentation | Where-Object { $_.path -match '/FastingController\.cs$' -and $_.requestType -eq 'StartFastingHttpRequest' }).Count -ne 1 -or
    @($fasting.tests | Where-Object { $_.path -match 'FastingFeatureTests.Start.cs$' }).Count -ne 1) {
    throw 'StartFasting trace must preserve handler, mapped HTTP controller, and feature test evidence.'
}
if (@($fasting.presentation | Where-Object { $_.confidence -eq 'mapping-type' -and $_.requestType -ne 'StartFastingHttpRequest' }).Count -gt 0) {
    throw 'Unrelated HTTP request mappings leaked into StartFasting trace.'
}
foreach ($expectedContract in @('IFastingPlanWriteRepository', 'IFastingOccurrenceWriteRepository')) {
    if (@($fasting.implementations | Where-Object { $_.contract -eq $expectedContract -and $_.viaContract -ne $expectedContract -and $_.path -match '^Modules/Fasting/Infrastructure/' }).Count -ne 1) {
        throw "Inherited repository implementation missing for $expectedContract."
    }
}
if (@($fasting.unresolvedDependencies) -notcontains 'TimeProvider' -or @($fasting.limitations).Count -eq 0) {
    throw 'Trace must disclose unresolved framework dependencies and bounded source-navigation depth.'
}
foreach ($queryName in @('GetAdminMailInboxMessagePageQuery')) {
    $queryTrace = & $backendTraceScript -Query $queryName -Format Json | ConvertFrom-Json
    if (@($queryTrace.presentation | Where-Object { $_.confidence -eq 'mapping-type' -and $_.requestType -match 'HttpQuery$' -and $_.path -match 'Controller\.cs$' }).Count -ne 1) {
        throw "HTTP query mapping lost its controller for $queryName."
    }
}
$mailClientEdge = @($queryTrace.nestedDependencies | Where-Object contract -eq 'IMailInboxClient')
if ($mailClientEdge.Count -ne 1 -or @($mailClientEdge[0].implementations | Where-Object path -eq 'Services/MailInbox/FoodDiary.MailInbox.Client/MailInboxClient.cs').Count -ne 1) {
    throw 'Admin reader trace must expose the external-service client package as its next source hop.'
}
$providerTrace = & $backendTraceScript -Query SearchOpenFoodFactsQuery -Format Json | ConvertFrom-Json
$providerMapping = @($providerTrace.presentation | Where-Object confidence -eq 'mapping-method')
if ($providerMapping.Count -ne 1 -or $providerMapping[0].method -ne 'OpenFoodFactsHttpMappings.ToSearchQuery' -or $providerMapping[0].path -notmatch '/OpenFoodFactsController\.cs$') {
    throw 'Static mapping trace must follow the search factory, without unrelated barcode mappings.'
}
foreach ($directContract in @('IOpenFoodFactsService', 'IOpenFoodFactsProductCacheReadRepository', 'IOpenFoodFactsProductCacheWriteRepository', 'IUnitOfWork')) {
    $implementation = @($providerTrace.implementations | Where-Object contract -eq $directContract)
    if (@($providerTrace.dependencies) -notcontains $directContract -or $implementation.Count -ne 1 -or $implementation[0].evidence -ne 'source-declaration') {
        throw "Search handler trace lost a direct source-linked dependency after facade retirement: $directContract."
    }
}
$publisherEdge = @($providerTrace.nestedDependencies | Where-Object contract -eq 'IDomainEventPublisher')
if ($publisherEdge.Count -ne 1 -or $publisherEdge[0].parentSymbol -ne 'EfUnitOfWork' -or $publisherEdge[0].status -ne 'source-candidate' -or
    @($publisherEdge[0].implementations | Where-Object path -eq 'Shared/FoodDiary.Persistence.Runtime/Events/MediatorDomainEventPublisher.cs').Count -ne 1) {
    throw 'Nested persistence trace lost the source-linked domain event publisher.'
}
if ($providerTrace.nestedDependenciesTruncated -or @($providerTrace.nestedDependencies | Where-Object parentSymbol -notin @($providerTrace.implementations.implementation)).Count -gt 0) {
    throw 'Nested dependency trace must stop after one service hop and preserve complete bounded results.'
}
$exactRequests = @(& $backendTraceScript -Query 'LoginCommand, DismissContentReportCommand' -Limit 3 -Format Json | ConvertFrom-Json)
if ($exactRequests.Count -ne 3 -or @($exactRequests | Where-Object request -CEQ 'LoginCommand').Count -ne 1 -or
    @($exactRequests | Where-Object request -CEQ 'GoogleLoginCommand').Count -gt 0) {
    throw 'The password login command must be selected by its exact name.'
}
$dismissAdmin = @($exactRequests | Where-Object { $_.handler.path -match '^Modules/Admin/.+DismissContentReportCommandHandler\.cs$' })
$dismissOwner = @($exactRequests | Where-Object { $_.handler.path -match '^Modules/ContentReports/.+DismissContentReportCommandHandler\.cs$' })
if ($dismissAdmin.Count -ne 1 -or $dismissOwner.Count -ne 1 -or
    $dismissAdmin[0].requestDefinition.path -notmatch '^Modules/Admin/Application/' -or
    $dismissOwner[0].requestDefinition.path -notmatch '^Modules/ContentReports/Contracts/' -or
    @($dismissAdmin[0].tests | Where-Object { $_.path -match '/ContentReportModerationTests\.cs$' }).Count -gt 0 -or
    @($dismissOwner[0].tests | Where-Object { $_.path -match '/ContentReportModerationTests\.cs$' }).Count -ne 1 -or
    @($dismissOwner[0].tests | Where-Object { $_.path -match '/ContentReportDispatchTests\.cs$' }).Count -ne 1) {
    throw 'The admin and owner content-report commands must retain distinct declarations and identity-bound tests, including the explicit cross-module alias.'
}
$facadeText = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../wiki.ps1') -Raw
if (-not $facadeText.Contains("if (-not `$FullTrace -and `$Format -eq 'Text')") -or
    -not $facadeText.Contains('$traceArguments.Compact = $true')) {
    throw 'Wiki trace facade does not default text output to compact mode.'
}

$frontendCompact = @(& $frontendTraceScript -Query 'FdUiSelectComponent' -Compact 6>&1 | ForEach-Object { $_.ToString() })
$frontendFull = @(& $frontendTraceScript -Query 'FdUiSelectComponent' 6>&1 | ForEach-Object { $_.ToString() })
if ($frontendCompact -notcontains '  Compact trace: use -FullTrace for every match and consumer.') { throw 'Frontend compact trace omitted its expansion hint.' }
if ($frontendCompact.Count -ge $frontendFull.Count) { throw 'Frontend compact trace did not reduce output.' }

$invalidRoot = Join-Path ([IO.Path]::GetTempPath()) "llm-wiki-trace-schema-$PID"
$null = New-Item -ItemType Directory -Path $invalidRoot -Force
try {
    [IO.File]::WriteAllText((Join-Path $invalidRoot 'frontend-index.json'), '{"schemaVersion":0,"symbols":[{"name":"Old"}],"routes":[]}', [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $invalidRoot 'frontend-contract-index.json'), '{"schemaVersion":0,"components":[],"apiCalls":[],"consumerEdges":[]}', [Text.UTF8Encoding]::new($false))
    $sourceSelectionError = $null
    try { & $frontendTraceScript -Query Old -IndexRoot $invalidRoot 2>&1 | Out-Null } catch { $sourceSelectionError = $_.Exception.Message }
    if ($sourceSelectionError -notmatch 'Custom JSON query indexes are unsupported') {
        throw "Frontend trace accepted a custom JSON root without explicit source selection: $sourceSelectionError"
    }
} finally { Remove-Item -LiteralPath $invalidRoot -Recurse -Force -ErrorAction SilentlyContinue }

$backendCompact = @(& $backendTraceScript -Query 'StartPremiumTrial' -Compact 6>&1 | ForEach-Object { $_.ToString() })
$backendFull = @(& $backendTraceScript -Query 'StartPremiumTrial' 6>&1 | ForEach-Object { $_.ToString() })
if ($backendCompact -notcontains '  Compact trace: use -FullTrace for every match and consumer.') { throw 'Backend compact trace omitted its expansion hint.' }
if ($backendCompact.Count -gt ($backendFull.Count + 1)) { throw 'Backend compact trace expanded output beyond its one-line hint.' }
$multiSymbolTrace = @(& $backendTraceScript `
    -Query 'UpdateMenstrualEpisode, ConfirmPeriodStart' `
    -Format Json | ConvertFrom-Json)
if ($multiSymbolTrace.Count -eq 1 -and $multiSymbolTrace[0] -is [Array]) {
    $multiSymbolTrace = @($multiSymbolTrace[0])
}
if ($multiSymbolTrace.Count -lt 2) { throw 'Multi-symbol backend trace collapsed independent symbol queries.' }
foreach ($expectedQuery in @('UpdateMenstrualEpisode', 'ConfirmPeriodStart')) {
    $match = @($multiSymbolTrace | Where-Object { @($_.match.matchedQueries) -contains $expectedQuery })
    if ($match.Count -eq 0 -or @($match[0].impact.symbols).Count -lt 2 -or @($match[0].impact.consumers).Count -eq 0) {
        throw "Multi-symbol backend trace omitted direct symbols or consumers for '$expectedQuery'."
    }
}
$noMatchQuery = 'zzqnosuchsymbol92841'
$noMatch = @(& $backendTraceScript -Query $noMatchQuery -Compact 6>&1 | ForEach-Object { $_.ToString() })
if ($LASTEXITCODE -ne 0 -or $noMatch -notcontains "No request handlers matched '$noMatchQuery'.") {
    throw 'Backend semantic no-match must return an empty successful fragment instead of failing the facade.'
}

$broadBackendQuery = 'Recipes handlers storage consumers boundaries'
$facadeOutput = @(& (Join-Path $PSScriptRoot '../wiki.ps1') trace -Fast -Module Recipes -Query $broadBackendQuery 6>&1 | ForEach-Object { $_.ToString() })
if ($LASTEXITCODE -ne 0 -or $facadeOutput -match 'PropertyNotFoundStrict|The property .path. cannot be found') {
    throw "Broad backend semantic fallback failed through the facade: $($facadeOutput -join [Environment]::NewLine)"
}
if (-not ($facadeOutput -match 'candidate \[') -or $facadeOutput -match 'FavoriteRecipeService|AdminMailInboxComponent') {
    throw 'Broad backend trace did not return ranked backend graph candidates or was captured by the optional frontend probe.'
}

$mailInboxTrace = & (Join-Path $PSScriptRoot '../wiki.ps1') trace `
    -Query 'MailInbox SMTP receive persistence readiness telemetry' `
    -Layer Backend `
    -Module MailInbox `
    -PathPrefix 'Services/MailInbox/' `
    -Limit 8 `
    -Format Json | ConvertFrom-Json
$rankedCandidates = @($mailInboxTrace.candidates)
$exactSymbols = @($mailInboxTrace.symbols)
$firstBackendMatch = if ($rankedCandidates.Count -gt 0) { $rankedCandidates[0] } elseif ($exactSymbols.Count -gt 0) { $exactSymbols[0] } else { $null }
if ($null -eq $firstBackendMatch -or $firstBackendMatch.path -notmatch '^Services/MailInbox/' -or $firstBackendMatch.path -match '/tests?/' -or $firstBackendMatch.path -match 'Web\.Client') {
    throw 'Backend trace filters did not rank a production MailInbox candidate first.'
}
if ($rankedCandidates.Count -gt 0 -and (-not $rankedCandidates[0].PSObject.Properties['confidence'] -or @($rankedCandidates[0].reasons).Count -eq 0)) {
    throw 'Ranked trace candidates omitted confidence or ranking explanations.'
}

$namespaceFacadeOutput = @(& (Join-Path $PSScriptRoot '../wiki.ps1') trace -Fast -Query 'FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers' 6>&1 | ForEach-Object { $_.ToString() })
$namespaceFacadeText = $namespaceFacadeOutput -join [Environment]::NewLine
if ($LASTEXITCODE -ne 0 -or $namespaceFacadeText -notmatch 'namespace filter:.*ControllerConventionsTests.cs' -or $namespaceFacadeText -match 'falling back to semantic trace') {
    throw "Qualified namespace trace did not stay on the graph route: $($namespaceFacadeOutput -join [Environment]::NewLine)"
}

Write-Host 'LLM Wiki trace-output smoke passed: compact text is bounded and full trace remains available.'
