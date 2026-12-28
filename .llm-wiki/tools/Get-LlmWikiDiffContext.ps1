[CmdletBinding()]
param(
    [string]$BaseRef = 'HEAD',
    [string]$HeadRef,
    [string[]]$ChangedPath,
    [string[]]$BaselineExcludedPath,
    [ValidateSet('Sqlite')]
    [string]$CompiledIndexSource = 'Sqlite',
    [switch]$IncludeFrontendFeatures,
    [object]$CompiledIndexInput,
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text',
    [ValidateRange(1, 20)]
    [int]$Limit = 8,
    # Internal JSON consumers request only the evidence they use.
    [ValidateSet('Full', 'Brief', 'TestPlan')]
    [string]$Projection = 'Full',
    # Pass impact to the calling brief without a second JSON round trip.
    [ref]$TaskBriefImpactOut,
    [ref]$TestPlanContractsOut
)

$ErrorActionPreference = 'Stop'
if ($null -ne $TaskBriefImpactOut) { $TaskBriefImpactOut.Value = $null }
if ($null -ne $TestPlanContractsOut) { $TestPlanContractsOut.Value = $null }
if ($Projection -ne 'Full' -and $Format -ne 'Json') {
    throw 'A partial diff projection requires JSON output.'
}
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitRenames.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiChangeSemantics.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiModuleTestRoots.ps1')
$catalogPath = Join-Path $wikiRoot 'generated/repository-catalog.json'
$symbolIndexPath = Join-Path $wikiRoot 'generated/csharp-symbol-index.json'
$frontendIndexPath = Join-Path $wikiRoot 'generated/frontend-index.json'

function Write-DiffJson([System.Collections.IDictionary]$Result) {
    if ($Projection -eq 'Full') {
        $Result | ConvertTo-Json -Depth 10
        return
    }

    $fields = @('changedPaths', 'scopes', 'modules')
    if ($Projection -eq 'Brief') {
        $fields += 'wikiPages', 'generatedActions', 'warnings'
    } else {
        $fields += 'focusedTests', 'recommendedChecks'
    }
    $selection = [ordered]@{}
    foreach ($field in $fields) { $selection[$field] = $Result[$field] }
    $selection | ConvertTo-Json -Depth 10
}

function ConvertTo-RepositoryPath {
    param([string]$Path)
    return ConvertTo-LlmWikiRepositoryPath $Path
}

function ConvertTo-Slug {
    param([string]$Name)

    return [regex]::Replace($Name, '([a-z0-9])([A-Z])', '$1-$2').ToLowerInvariant()
}

$renames = @()
$implicitQaArtifacts = @()
if (-not $PSBoundParameters.ContainsKey('ChangedPath')) {
    $workspaceHead = Test-LlmWikiWorkspaceHeadRef $HeadRef
    $gitArguments = @('diff', '--name-only', '--diff-filter=ACMRD', $BaseRef)
    if (-not $workspaceHead) {
        $gitArguments += $HeadRef
    }
    $gitArguments += '--'
    $ChangedPath = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments $gitArguments -FailureMessage "git diff failed for base '$BaseRef' and head '$HeadRef'.")

    if ($workspaceHead) {
        $untrackedPaths = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--others', '--exclude-standard') -FailureMessage 'git ls-files failed while collecting untracked paths.')
        $implicitQaArtifacts = @($untrackedPaths | Where-Object { $_ -match '^output/(?:playwright|maintenance|qa|wiki-feedback)(?:/|$)' })
        $ChangedPath += @($untrackedPaths | Where-Object { $_ -notin $implicitQaArtifacts })
    }
    $renames = @(Get-LlmWikiGitRenames -RepositoryRoot $repositoryRoot -BaseRef $BaseRef -HeadRef $(if ($workspaceHead) { '' } else { $HeadRef }))
}

$allChangedPaths = @(
    $ChangedPath |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        ForEach-Object { ConvertTo-RepositoryPath $_ } |
        Sort-Object -Unique
)
$derivedWikiPaths = @($allChangedPaths | Where-Object { $_ -match '^\.llm-wiki/generated/' })
$reviewMetadataPaths = @($allChangedPaths | Where-Object {
    $_ -match '^\.llm-wiki/reviews/' -or $_ -match '(?i)(review-receipt|source-impact-review)'
})
$operationalArtifacts = @($allChangedPaths | Where-Object {
    $_ -eq '.llm-wiki/knowledge/verification-telemetry.json' -or
    $_ -match '^\.artifacts/llm-wiki/'
}) + $implicitQaArtifacts
$changedPaths = @($allChangedPaths |
    Where-Object { $_ -notin $derivedWikiPaths -and $_ -notin $reviewMetadataPaths -and $_ -notin $operationalArtifacts } |
    Sort-Object -Unique)
$baselineExcludedPaths = @(
    $BaselineExcludedPath |
        Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
        ForEach-Object { ConvertTo-RepositoryPath $_ } |
        Sort-Object -Unique
)
$workspaceContextScopes = [Collections.Generic.List[string]]::new()
if (@($baselineExcludedPaths | Where-Object { $_ -match '\.cs$|\.csproj$|Directory\.(Build|Packages)\.props$' }).Count -gt 0) { $workspaceContextScopes.Add('Backend') }
if (@($baselineExcludedPaths | Where-Object { $_ -match 'Presentation|Web\.Api/.+\.cs$|Controller\.cs$|/Snapshots/' }).Count -gt 0) { $workspaceContextScopes.Add('Api') }
if (@($baselineExcludedPaths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/|^FoodDiary\.Mobile/' }).Count -gt 0) { $workspaceContextScopes.Add('Frontend') }
if (@($baselineExcludedPaths | Where-Object { $_ -match 'Infrastructure/.*(Persistence|Migration)|Migrations?/|ModelSnapshot\.cs$' }).Count -gt 0) { $workspaceContextScopes.Add('Database') }
if ($changedPaths.Count -eq 0) {
    $emptyResult = [ordered]@{
        changedPaths = @()
        allChangedPaths = $allChangedPaths
        productPaths = @()
        sourceChangedPaths = @()
        derivedWikiPaths = $derivedWikiPaths
        reviewMetadataPaths = $reviewMetadataPaths
        operationalArtifacts = $operationalArtifacts
        renames = @($renames)
        baselineExcludedPaths = $baselineExcludedPaths
        workspaceContextScopes = @($workspaceContextScopes | Sort-Object -Unique)
        scopes = @()
        modules = @()
        projects = @()
        agentGuides = @()
        wikiPages = @()
        focusedTests = @()
        generatedActions = @()
        warnings = @()
        recommendedChecks = @()
    }
    if ($Format -eq 'Json') {
        Write-DiffJson $emptyResult
    } else {
        Write-Host 'LLM Wiki diff context: no task-delta paths.'
        if ($baselineExcludedPaths.Count -gt 0) {
            Write-Host "Workspace context excluded by task baseline: $($baselineExcludedPaths.Count) path(s); scopes=$(if ($workspaceContextScopes.Count) { @($workspaceContextScopes | Sort-Object -Unique) -join ', ' } else { 'none detected' })."
            Write-Host 'Use -ChangedPath explicitly to include any of those paths in the current task; they are shown but not silently claimed from another session.'
        }
    }
    return
}

function Read-IndexWhenPathIsPresent([string]$Path, [string[]]$CandidatePath) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        return [pscustomobject]@{ index = $null; bytesRead = 0 }
    }
    $raw = [System.IO.File]::ReadAllText($Path)
    foreach ($candidate in $CandidatePath) {
        if ($raw.IndexOf($candidate, [System.StringComparison]::Ordinal) -ge 0) {
            return [pscustomobject]@{ index = ($raw | ConvertFrom-Json); bytesRead = $raw.Length }
        }
    }
    return [pscustomobject]@{ index = $null; bytesRead = $raw.Length }
}
$compiledIndexStopwatch = [Diagnostics.Stopwatch]::StartNew()
$compiledIndexDiagnostics = $null
$reusedCompiledInput = $null -ne $CompiledIndexInput
if ($reusedCompiledInput) {
    if (-not [bool]$CompiledIndexInput.ready -or
        [string]$CompiledIndexInput.source -ne 'sqlite-compiled-index' -or
        [string]$CompiledIndexInput.selectionMode -ne 'context') {
        throw 'Reused SQLite compiled-index input must be a ready context selection.'
    }
    $compiledResult = [pscustomobject]@{
        ready = $true
        source = [string]$CompiledIndexInput.source
        selectionMode = 'changed-paths-reused'
        catalog = $CompiledIndexInput.catalog
        symbols = @($CompiledIndexInput.symbols | Where-Object { $changedPaths -contains [string]$_.path })
        frontendSymbols = @($CompiledIndexInput.frontendSymbols | Where-Object { $changedPaths -contains [string]$_.path })
        sourceHashes = $CompiledIndexInput.sourceHashes
        scannedRecords = [int]$CompiledIndexInput.scannedRecords
        returnedRecords = [int]$CompiledIndexInput.returnedRecords
        durationMs = 0
    }
} else {
    . (Join-Path $PSScriptRoot 'Ensure-LlmWikiSqliteProjection.ps1')
    $combineImpact = $Projection -eq 'Brief' -and $null -ne $TaskBriefImpactOut -and -not $IncludeFrontendFeatures
    $combineContracts = $Projection -eq 'TestPlan' -and $null -ne $TestPlanContractsOut -and -not $IncludeFrontendFeatures -and
        @($changedPaths -match '^FoodDiary\.Web\.Client/|\.(?:ts|html)$').Count -gt 0 -and
        (Test-Path -LiteralPath (Join-Path $wikiRoot 'generated/frontend-contract-index.json'))
    $compiledResult = Invoke-LlmWikiSqliteQuery -Arguments @{
        Action = 'compiled-context'
        CompiledMode = if ($combineImpact) { 'Brief' }
            elseif ($Projection -eq 'TestPlan' -and -not $IncludeFrontendFeatures) { 'TestPlan' }
            else { 'ChangedPaths' }
        ChangedPath = $changedPaths
        IncludeFrontendFeatures = [bool]$IncludeFrontendFeatures
        IncludeTestPlanContracts = $combineContracts
    }
    if ($combineContracts) { $TestPlanContractsOut.Value = $compiledResult.frontendContracts }
    if ($combineImpact) {
        $TaskBriefImpactOut.Value = [pscustomobject]@{
            result = $compiledResult.taskBriefImpact
            roundTripDurationMs = [Math]::Round($compiledIndexStopwatch.Elapsed.TotalMilliseconds, 2)
        }
    }
}
if (-not [bool]$compiledResult.ready) {
    throw "SQLite compiled-index projection is unavailable ($($compiledResult.unavailableReason)). Run ./.llm-wiki/wiki.ps1 graph-build and retry."
}
$catalog = $compiledResult.catalog
if ($Projection -eq 'Full') {
    $symbolIndex = [pscustomobject]@{ symbols = @($compiledResult.symbols) }
    $frontendIndex = [pscustomobject]@{ symbols = @($compiledResult.frontendSymbols) }
    $compiledIndexDiagnostics = [ordered]@{
        source = [string]$compiledResult.source
        selectionMode = [string]$compiledResult.selectionMode
        sqlDurationMs = [double]$compiledResult.durationMs
        scannedRecords = [int]$compiledResult.scannedRecords
        candidateRecords = [int]$compiledResult.returnedRecords
        returnedRecords = 0
        sourceBytesRead = $null
        sourceHashes = $compiledResult.sourceHashes
    }
    if ($IncludeFrontendFeatures) {
        $compiledIndexDiagnostics['frontendFeatures'] = @($compiledResult.frontendFeatureCatalog)
        $compiledIndexDiagnostics['sourceBytesVerified'] = $compiledResult.sourceBytesVerified
    }
    if ($reusedCompiledInput) {
        $compiledIndexDiagnostics['reusedFromSelectionMode'] = [string]$CompiledIndexInput.selectionMode
        $compiledIndexDiagnostics['reusedSqlDurationMs'] = [double]$CompiledIndexInput.durationMs
    }
    $compiledIndexStopwatch.Stop()
    $compiledIndexDiagnostics['roundTripDurationMs'] = [Math]::Round($compiledIndexStopwatch.Elapsed.TotalMilliseconds, 2)
}
$scopes = [ordered]@{
    Backend = @($changedPaths | Where-Object {
        $_ -match '\.cs$|\.csproj$|Directory\.(Build|Packages)\.props$' -or
        $_ -match '^(?:FoodDiary\.(?:Domain|Application(?:\.[^/]+)?|Infrastructure|Presentation\.Api|Web\.Api)|Services/MailInbox/FoodDiary\.[^/]+|Services/MailRelay/FoodDiary\.[^/]+)(?:/)?$'
    }).Count -gt 0
    Api = @($changedPaths | Where-Object {
        $_ -match 'Presentation|Web\.Api(?:/|$)|Controller\.cs$|/Snapshots/'
    }).Count -gt 0
    Frontend = @($changedPaths | Where-Object {
        $_ -match '^FoodDiary\.Web\.Client/|^FoodDiary\.Mobile/'
    }).Count -gt 0
    Database = @($changedPaths | Where-Object {
        $_ -match '(?:^|/)FoodDiary\.Infrastructure(?:/|$)|Infrastructure/.*(Persistence|Migration)|Migrations?/|ModelSnapshot\.cs$'
    }).Count -gt 0
    Tests = @($changedPaths | Where-Object { $_ -match '(^|/)tests/' -or $_ -match '\.(spec\.ts|test\.mjs)$' }).Count -gt 0
    Documentation = @($changedPaths | Where-Object {
        $_ -match '(^|/)(AGENTS|README)\.md$|^docs/|^\.llm-wiki/|^\.agents/.+\.md$'
    }).Count -gt 0
    Tooling = @($changedPaths | Where-Object {
        $_ -match '^(?:scripts/ai|\.llm-wiki/(?:tools|policies)|FoodDiary\.Development\.Mcp|Tooling/(?:Testing|tests/FoodDiary\.Development\.Mcp\.Tests))(?:/|$)' -or
        $_ -match '^\.llm-wiki/wiki\.ps1$|^\.agents/skills/.+\.(?:json|ya?ml)$'
    }).Count -gt 0
    Configuration = @($changedPaths | Where-Object {
        $_ -match 'appsettings[^/]*\.json$|\.env\.example$|Options\.cs$'
    }).Count -gt 0
    Deployment = @($changedPaths | Where-Object {
        $_ -match '^\.github/workflows/deploy\.yml$|docker-compose[^/]*\.ya?ml$'
    }).Count -gt 0
    Localization = @($changedPaths | Where-Object { $_ -match '/assets/i18n/(en|ru)/.+\.json$' }).Count -gt 0
    Contracts = @($changedPaths | Where-Object {
        $_ -match '/Snapshots/|/Requests/|/Responses/|Controller\.cs$'
    }).Count -gt 0
}
$activeScopes = @($scopes.GetEnumerator() | Where-Object { $_.Value } | ForEach-Object { $_.Key })

$candidateModules = [System.Collections.Generic.List[object]]::new()
$moduleGraph = Get-Content -LiteralPath (Join-Path $repositoryRoot 'docs/architecture/module-dependencies.json') -Raw | ConvertFrom-Json
$moduleNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($graphModule in $catalog.applicationModules) {
    $null = $moduleNames.Add($graphModule.name)
    $candidateModules.Add([pscustomobject]@{
        name = $graphModule.name
        dependencies = @($graphModule.dependencies)
        origin = 'module-graph'
        projectRoot = $null
    })
}
foreach ($extractedModule in $catalog.extractedApplicationModules) {
    if ($moduleNames.Add($extractedModule.name)) {
        $graphEntry = $moduleGraph.modules.PSObject.Properties[[string]$extractedModule.name]
        if ($null -eq $graphEntry) { throw "Extracted module '$($extractedModule.name)' has no declared dependency graph entry." }
        $candidateModules.Add([pscustomobject]@{
            name = $extractedModule.name
            dependencies = @($graphEntry.Value)
            origin = 'extracted-project'
            projectRoot = (Split-Path -Parent $extractedModule.project).Replace('\', '/')
        })
    }
}

$moduleMatches = [System.Collections.Generic.List[object]]::new()
foreach ($module in $candidateModules) {
    $name = [string]$module.name
    $pathRoots = @(
        "Modules/$name"
        "FoodDiary.Application/$name"
        "FoodDiary.Application.$name"
        "FoodDiary.Presentation.Api/Features/$name"
        "FoodDiary.ReadModel.Composition/$name"
        "FoodDiary.Web.Client/src/app/features/$name"
        $module.projectRoot
    )
    $escapedRoots = foreach ($pathRoot in $pathRoots) {
        if ($pathRoot) { [regex]::Escape($pathRoot) }
    }
    $rootAlternatives = $escapedRoots -join '|'
    $matchingPaths = @($changedPaths -match "^(?:$rootAlternatives)(?:/|$)")
    if ($matchingPaths.Count -eq 0) {
        continue
    }

    $consumers = @(
        $candidateModules |
            Where-Object { @($_.dependencies) -contains $name } |
            ForEach-Object { $_.name } |
            Sort-Object
    )
    $moduleMatches.Add([pscustomobject]@{
        name = $name
        origin = $module.origin
        score = $matchingPaths.Count
        changedPaths = $matchingPaths
        dependencies = @($module.dependencies)
        consumers = $consumers
        wikiPage = ".llm-wiki/generated/modules/$(ConvertTo-Slug $name).md"
    })
}
$matchedModules = @(
    $moduleMatches |
        Sort-Object @{ Expression = 'score'; Descending = $true }, name |
        Select-Object -First $Limit
)

$matchedProjects = @()
if ($Projection -ne 'Brief') {
    $projectMatches = [System.Collections.Generic.List[object]]::new()
    foreach ($project in $catalog.dotnet.projects) {
        $projectDirectory = [IO.Path]::GetDirectoryName($project.path).Replace('\', '/')
        $prefix = if ($projectDirectory) { "$projectDirectory/" }
        $matchCount = 0
        foreach ($path in $changedPaths) {
            if ($path -eq $project.path -or ($prefix -and $path.StartsWith($prefix))) { $matchCount++ }
        }
        if ($matchCount -gt 0) {
            $projectMatches.Add([pscustomobject]@{
                name = $project.name
                path = $project.path
                isTestProject = [bool]$project.isTestProject
                changedFiles = $matchCount
            })
        }
    }
    $matchedProjects = @(
        $projectMatches |
            Sort-Object @{ Expression = 'changedFiles'; Descending = $true }, path |
            Select-Object -First $Limit
    )
}

$changedPathSet = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($changedPath in $changedPaths) {
    $null = $changedPathSet.Add($changedPath)
}

$changedSymbols = @()
$changedFrontendSymbols = @()
$applicableGuides = @()
if ($Projection -eq 'Full') {
    if ($null -ne $symbolIndex) {
        $changedSymbols = @(
            $symbolIndex.symbols |
                Where-Object { $changedPathSet.Contains([string]$_.path) } |
                Sort-Object path, line |
                Select-Object -First ($Limit * 3)
        )
    }
    if ($null -ne $frontendIndex) {
        $changedFrontendSymbols = @(
            $frontendIndex.symbols |
                Where-Object { $changedPathSet.Contains([string]$_.path) } |
                Sort-Object path, line |
                Select-Object -First ($Limit * 3)
        )
    }
    $compiledIndexDiagnostics['returnedRecords'] = $changedSymbols.Count + $changedFrontendSymbols.Count

    $guidePaths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    $null = $guidePaths.Add('AGENTS.md')
    foreach ($changedPath in $changedPaths) {
        foreach ($guidePath in $catalog.knowledgeSources.agentGuides) {
            $guideDirectory = (Split-Path -Parent $guidePath).Replace('\', '/')
            if (-not [string]::IsNullOrWhiteSpace($guideDirectory) -and $changedPath.StartsWith("$guideDirectory/")) {
                $null = $guidePaths.Add([string]$guidePath)
            }
        }
    }
    $applicableGuides = @($guidePaths | Sort-Object { ($_ -split '/').Count }, { $_ })
}

$impactedWikiPages = [System.Collections.Generic.List[object]]::new()
if ($Projection -ne 'TestPlan') {
    $wikiReadme = Join-Path $wikiRoot 'README.md'
    $wikiPages = Get-ChildItem -LiteralPath $wikiRoot -Recurse -File -Filter '*.md'
    foreach ($page in $wikiPages) {
        if ($page.FullName -eq $wikiReadme) { continue }
        # The document body can be large. Keep only matching sources and require
        # a closing delimiter before treating the header as evidence.
        $reader = [IO.File]::OpenText($page.FullName)
        $inSources = $false
        $changedSources = [Collections.Generic.List[string]]::new()
        try {
            if ($reader.ReadLine() -ne '---') { continue }
            while ($null -ne ($line = $reader.ReadLine()) -and $line -ne '---') {
                if (-not $inSources) {
                    $inSources = $line -ceq 'sources:'
                } elseif ($line -match '^\s+-\s+(.+?)\s*$') {
                    $source = $Matches[1]
                    if ($source.StartsWith('./') -or $source.Contains('\') -or $source[0] -eq [char]0xFEFF) {
                        $source = ConvertTo-RepositoryPath $source
                    }
                    if ($changedPathSet.Contains($source)) { $changedSources.Add($source) }
                } elseif ($line -match '^\S') {
                    $inSources = $false
                }
            }
        } finally {
            $reader.Dispose()
        }
        if ($line -eq '---' -and $changedSources.Count -gt 0) {
            $impactedWikiPages.Add([pscustomobject]@{
                path = [IO.Path]::GetRelativePath($repositoryRoot, $page.FullName).Replace('\', '/')
                changedSources = $changedSources.ToArray()
            })
        }
    }
    foreach ($module in $matchedModules) {
        if (-not @($impactedWikiPages | Where-Object { $_.path -eq $module.wikiPage }).Count) {
            $impactedWikiPages.Add([pscustomobject]@{
                path = $module.wikiPage
                changedSources = @($module.changedPaths)
            })
        }
    }
}

$focusedTests = [System.Collections.Generic.List[string]]::new()
if ($Projection -ne 'Brief') {
    if ($matchedModules.Count -gt 0) {
        $testRoots = @('tests', 'Hosts/tests', 'Platform/tests', 'Shared/tests', 'Tooling/tests',
            'Services/MailRelay/tests', 'Services/MailInbox/tests') + @(Get-LlmWikiModuleTestRoots -RepositoryRoot $repositoryRoot)
        $testPathspecs = @($testRoots | ForEach-Object { "$_/**/*.cs" })
        $repositoryTestSources = @(
            Invoke-LlmWikiGitPathList `
                -RepositoryRoot $repositoryRoot `
                -Arguments (@('ls-files', '--cached', '--others', '--exclude-standard', '--') + $testPathspecs) `
                -FailureMessage 'Unable to enumerate focused test candidates.'
        )
    }
    foreach ($module in $matchedModules) {
        $escapedName = [regex]::Escape($module.name)
        $moduleTestPrefix = "Modules/$($module.name)/tests/"
        $testPattern = "/$escapedName(/|[^/]*Tests?\.cs$)"
        $matchingTests = $repositoryTestSources -match $testPattern
        $candidateTests = @(
            $matchingTests | Sort-Object @{ Expression = { $_.StartsWith($moduleTestPrefix, [StringComparison]::OrdinalIgnoreCase) }; Descending = $true }, { $_ } |
                Select-Object -First 8
        )
        foreach ($candidateTest in $candidateTests) {
            if (-not $focusedTests.Contains($candidateTest)) {
                $focusedTests.Add($candidateTest)
            }
        }
    }
}

$generatedActions = [System.Collections.Generic.List[string]]::new()
if (@($changedPaths | Where-Object {
    $_ -match '\.csproj$|Controller\.cs$|(^|/)AGENTS\.md$|^docs/.+\.md$|FoodDiary\.Web\.Client/angular\.json$|docs/architecture/module-dependencies\.json$'
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiCatalog.ps1')
}
if (@($changedPaths | Where-Object {
    $_ -match '\.cs$' -and $_ -notmatch '(^|/)tests/|/Migrations?/'
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiSymbolIndex.ps1')
}
if (@($changedPaths | Where-Object {
    $_ -match '^FoodDiary\.Web\.Client/.+\.(ts|json)$' -or
    $_ -eq 'FoodDiary.Web.Client/angular.json'
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiFrontendIndex.ps1')
}
if ($scopes.Configuration) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiConfigurationIndex.ps1')
}
if (@($changedPaths | Where-Object {
    $_ -match '\.(cs|ts)$' -and $_ -notmatch '(^|/)tests/|/Migrations?/|\.(spec|test)\.ts$'
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiQualityIndex.ps1')
}
if (@($changedPaths | Where-Object {
    $_ -eq 'docker-compose.yml' -or
    ($_ -match '\.cs$' -and $_ -match 'Client|Gateway|Transport|HostedService|Job|Consumer|Publisher|Webhook|DependencyInjection')
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiRuntimeTopology.ps1')
}
if (@($changedPaths | Where-Object {
    $_ -match '\.cs$' -and $_ -notmatch '(^|/)tests/|/Migrations?/'
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiSensitiveDataIndex.ps1')
}
if ($matchedModules.Count -gt 0 -or
    $changedPathSet.Contains('docs/architecture/module-dependencies.json') -or
    @($changedPaths | Where-Object { $_ -match 'Controller\.cs$' }).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiModulePages.ps1')
}

$warnings = [System.Collections.Generic.List[string]]::new()
$migrationPathsChanged = @($changedPaths | Where-Object {
    $_ -match '(?i)(?:^|/)Migrations?/.*\.cs$' -or
    $_ -match '(?i)(?:^|/)[^/]*ModelSnapshot\.cs$'
}).Count -gt 0
if ($scopes.Contracts) {
    $warnings.Add('Swagger-visible route, payload, or status changes may require API contract snapshot updates.')
}
if ($scopes.Localization) {
    $warnings.Add('Keep English and Russian locale files aligned and verify Cyrillic rendering.')
}
if ($migrationPathsChanged) {
    $warnings.Add('Commit migration and Designer files together; format generated migration code.')
}
if ($scopes.Configuration) {
    $warnings.Add('Synchronize option validation, appsettings templates, environment examples, deployment values, and secret handling.')
}
if ($scopes.Deployment) {
    $warnings.Add('Record deployment ordering, mixed-version compatibility, post-deploy verification, and rollback or roll-forward strategy.')
}
if ($matchedModules.Count -gt 1) {
    $warnings.Add('Multiple business modules are affected; verify ownership and cross-module mutation boundaries.')
}

$recommendedChecks = [System.Collections.Generic.List[string]]::new()
if ($scopes.Backend) {
    $recommendedChecks.Add('dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj')
}
foreach ($project in $matchedProjects | Where-Object { $_.isTestProject }) {
    $recommendedChecks.Add("dotnet test $($project.path)")
}
if ($scopes.Api) {
    $recommendedChecks.Add('dotnet test Platform/tests/FoodDiary.Presentation.Api.Tests/FoodDiary.Presentation.Api.Tests.csproj')
    $recommendedChecks.Add('dotnet test Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FoodDiary.Web.Api.IntegrationTests.csproj')
}
if ($scopes.Frontend) {
    $recommendedChecks.Add('cd FoodDiary.Web.Client && npm run verify')
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1')
}
if ($scopes.Localization) {
    $recommendedChecks.Add('cd FoodDiary.Web.Client && npm run check:i18n')
}
if ($scopes.Database) {
    $recommendedChecks.Add('dotnet test Platform/tests/FoodDiary.Infrastructure.IntegrationTests/FoodDiary.Infrastructure.IntegrationTests.csproj')
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiDomainDataIndex.ps1')
}
if ($scopes.Backend -and @($changedPaths | Where-Object { $_ -match '(^|/)(FoodDiary\.Domain|FoodDiary\.MailInbox\.Domain|FoodDiary\.MailRelay\.Domain)/|^Modules/[^/]+/Domain/|^Shared/FoodDiary\.Domain\.Primitives/' }).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiDomainDataIndex.ps1')
}
if ($scopes.Backend -and @($changedPaths | Where-Object {
    $_ -match '\.cs$' -and (
        $_ -match 'Application\.Abstractions/' -or
        $_ -match '/(Requests|Responses|Commands|Queries|Events)/' -or
        $_ -match '\.(Client|Domain\.Primitives)/'
    )
}).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiBackendContractIndex.ps1')
}
if (@($changedPaths | Where-Object { $_ -match '/Persistence/Configurations/.+Configuration\.cs$|DbContext\.cs$' }).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiDomainDataIndex.ps1')
}
if (@($changedPaths | Where-Object { $_ -match '\.csproj$|^docs/architecture/module-dependencies\.json$' }).Count -gt 0) {
    $generatedActions.Add('./.llm-wiki/tools/Build-LlmWikiArchitectureHealthIndex.ps1')
}
$uniqueChecks = @($recommendedChecks | Sort-Object -Unique)

$result = [ordered]@{
    changedPaths = $changedPaths
    allChangedPaths = $allChangedPaths
    productPaths = $changedPaths
    sourceChangedPaths = $changedPaths
    derivedWikiPaths = $derivedWikiPaths
    reviewMetadataPaths = $reviewMetadataPaths
    operationalArtifacts = $operationalArtifacts
    renames = @($renames)
    baselineExcludedPaths = $baselineExcludedPaths
    workspaceContextScopes = @($workspaceContextScopes | Sort-Object -Unique)
    scopes = $activeScopes
    modules = @($matchedModules)
    projects = @($matchedProjects)
    changedSymbols = $changedSymbols
    changedFrontendSymbols = $changedFrontendSymbols
    agentGuides = $applicableGuides
    wikiPages = @($impactedWikiPages | Sort-Object path)
    focusedTests = @($focusedTests | Select-Object -First ($Limit * 2))
    generatedActions = @($generatedActions)
    warnings = @($warnings)
    recommendedChecks = $uniqueChecks
    compiledIndex = $compiledIndexDiagnostics
}

if ($Format -eq 'Json') {
    Write-DiffJson $result
    return
}

Write-Host "LLM Wiki diff context: $($changedPaths.Count) changed path(s)"
Write-Host "Scopes: $(if ($activeScopes.Count) { $activeScopes -join ', ' } else { 'none detected' })"
Write-Host "Compiled indexes: source=$($compiledIndexDiagnostics.source), candidates=$($compiledIndexDiagnostics.returnedRecords)/$($compiledIndexDiagnostics.scannedRecords), round-trip=$($compiledIndexDiagnostics.roundTripDurationMs)ms."
if ($baselineExcludedPaths.Count -gt 0) {
    Write-Host "Workspace context excluded by task baseline: $($baselineExcludedPaths.Count) path(s); scopes=$(if ($workspaceContextScopes.Count) { @($workspaceContextScopes | Sort-Object -Unique) -join ', ' } else { 'none detected' })."
    Write-Host 'Use -ChangedPath explicitly to include any of those paths in the current task; they are shown but not silently claimed from another session.'
}

function Write-Section {
    param(
        [string]$Title,
        [object[]]$Items,
        [scriptblock]$Formatter
    )
    if ($Items.Count -eq 0) {
        return
    }
    Write-Host ''
    Write-Host "${Title}:"
    foreach ($item in $Items) {
        Write-Host " - $(& $Formatter $item)"
    }
}

Write-Section 'Modules' @($result.modules) {
    param($item)
    $dependencies = if ($item.dependencies.Count) { $item.dependencies -join ', ' } else { 'none' }
    "$($item.name) ($($item.changedPaths.Count) changed path(s); depends on: $dependencies)"
}
Write-Section 'Projects' @($result.projects) { param($item) "$($item.path) ($($item.changedFiles) files)" }
Write-Section 'Changed C# symbols' @($result.changedSymbols) {
    param($item)
    "$($item.name) [$($item.role)] - $($item.path):$($item.line)"
}
Write-Section 'Changed frontend symbols' @($result.changedFrontendSymbols) {
    param($item)
    "$($item.name) [$($item.role)] - $($item.path):$($item.line)"
}
Write-Section 'Applicable guides' @($result.agentGuides) { param($item) $item }
Write-Section 'Wiki pages to review' @($result.wikiPages) { param($item) $item.path }
Write-Section 'Focused tests' @($result.focusedTests) { param($item) $item }
Write-Section 'Generated artifacts to refresh' @($result.generatedActions) { param($item) $item }
Write-Section 'Warnings' @($result.warnings) { param($item) $item }
Write-Section 'Recommended checks' @($result.recommendedChecks) { param($item) $item }
