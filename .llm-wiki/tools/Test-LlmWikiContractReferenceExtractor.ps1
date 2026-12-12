[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
. (Join-Path $PSScriptRoot 'LlmWikiSmokeSandbox.ps1')
$fixtureRoot = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'contract-reference'
$fixtureRootRelative = $fixtureRoot.Substring($repositoryRoot.Length + 1).Replace('\', '/')
$definitionRelative = "$fixtureRootRelative/Definition.cs"
$consumerRelative = "$fixtureRootRelative/Consumer.cs"
$definitionPath = Join-Path $repositoryRoot $definitionRelative
$consumerPath = Join-Path $repositoryRoot $consumerRelative

function Test-SupplementalContractDiscovery {
    $root = New-LlmWikiSmokeFixtureDirectory -RepositoryRoot $repositoryRoot -Name 'foreign-contracts' -IndependentRepository
    try {
        $tools = Join-Path $root '.llm-wiki/tools'
        $generated = Join-Path $root '.llm-wiki/generated'
        $null = New-Item -ItemType Directory -Path $tools, $generated -Force
        foreach ($file in @('Build-LlmWikiBackendContractIndex.ps1', 'LlmWikiGitPaths.ps1', 'LlmWikiIndexCache.ps1', 'LlmWikiJson.ps1')) {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $tools
        }
        $owner = 'Modules/Owner/Contracts/Results.cs'
        $handler = 'Modules/Reader/Application/ReportingHandler.cs'
        $worker = 'FoodDiary.JobManager/Worker.cs'
        $test = 'Modules/Reader/tests/ReportingTests.cs'
        $sources = @{
            $owner = "namespace Owner;\npublic record CrossModel;\npublic record LocalModel;\npublic record JobModel;\npublic enum ResultKind { Success }"
            $handler = "using Owner;\nnamespace Reader;\npublic class ReportingHandler(CrossModel value, ResultKind kind);"
            $worker = "using Owner;\nnamespace Worker;\npublic class Worker(JobModel value);"
            $test = "using Reader;\nnamespace Reader.Tests;\nclass Test(ReportingHandler handler);"
            'Modules/Owner/Application/Factory.cs' = "using Owner;\nclass Factory(LocalModel local);"
            'Modules/Reader/Application/Other.cs' = "using Owner;\nclass Other { string Name => ""LocalModel""; } // CrossModel"
            'Modules/Other/Application/Unrelated.cs' = "using AnotherOwner;\nclass Other(CrossModel model);"
            'Tooling/tests/Fixture.cs' = "using Reader;\nclass Fixture { string Name => ""ReportingHandler""; }"
        }
        foreach ($path in $sources.Keys) {
            $file = Join-Path $root $path
            $null = New-Item -ItemType Directory -Path (Split-Path -Parent $file) -Force
            [IO.File]::WriteAllText($file, $sources[$path].Replace('\n', [Environment]::NewLine))
        }
        $symbols = @(
            foreach ($model in @('CrossModel', 'LocalModel', 'JobModel')) {
                @{ name = $model; kind = 'record'; path = $owner; role = 'Other' }
            }
            @{ name = 'ResultKind'; kind = 'enum'; path = $owner; role = 'Other' }
            @{ name = 'ReportingHandler'; kind = 'class'; path = $handler; role = 'Handler' }
        )
        [IO.File]::WriteAllText((Join-Path $generated 'csharp-symbol-index.json'), (@{symbols=$symbols} | ConvertTo-Json -Depth 5))
        & (Join-Path $tools 'Build-LlmWikiBackendContractIndex.ps1') -DisableCompiledScanner
        $result = Get-Content -LiteralPath (Join-Path $generated 'backend-contract-index.json') -Raw | ConvertFrom-Json
        if ($result.summary.contracts -ne 3 -or $result.summary.consumerEdges -ne 3 -or
            $result.summary.testConsumerEdges -ne 0 -or $result.contracts.name -contains 'LocalModel' -or
            $result.contracts.name -contains 'ReportingHandler' -or $result.consumerEdges.contract -contains 'ReportingHandler') {
            throw 'Cross-module discovery leaked a handler, local type, string, comment or same-name type into the contract index.'
        }
        if (@($result.handlerTestEdges).Count -ne 1 -or $result.handlerTestEdges[0].contract -cne 'ReportingHandler' -or
            ($result.handlerTestEdges[0].definitionPaths -join ',') -cne $handler -or
            $result.handlerTestEdges[0].consumerPath -cne $test -or -not $result.handlerTestEdges[0].isTest) {
            throw 'The handler fixture lost its isolated test-only reference.'
        }
        $expected = @{ CrossModel = $handler; ResultKind = $handler; JobModel = $worker }
        foreach ($name in $expected.Keys) {
            $edges = @($result.consumerEdges | Where-Object contract -eq $name)
            if ($edges.Count -ne 1 -or $edges[0].consumerPath -cne $expected[$name]) {
                throw "Unexpected consumer of $name in the isolated contract fixture."
            }
        }
        $symbols += @{ name = 'IReader'; kind = 'interface'; path = $owner; role = 'Other' }
        [IO.File]::WriteAllText((Join-Path $generated 'csharp-symbol-index.json'), (@{symbols=$symbols} | ConvertTo-Json -Depth 5))
        [IO.File]::WriteAllText((Join-Path $root 'Tooling/tests/Fixture.cs'), 'class Fixture { string File => "IReader.cs"; }')
        [IO.File]::AppendAllText((Join-Path $root $test), 'class ReaderTest(IReader reader); // IReader')
        & (Join-Path $tools 'Build-LlmWikiBackendContractIndex.ps1') -DisableCompiledScanner
        $result = Get-Content -LiteralPath (Join-Path $generated 'backend-contract-index.json') -Raw | ConvertFrom-Json
        if (@($result.textOnlyTestMentions).Count -ne 1 -or $result.textOnlyTestMentions[0].consumerPath -cne 'Tooling/tests/Fixture.cs' -or
            $result.textOnlyTestMentions[0].contract -cne 'IReader' -or $result.summary.testConsumerEdges -ne 2) {
            throw 'Text-only fixture mentions must remain in the inventory, separate from direct uses.'
        }
    } finally {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}

try {
    $null = New-Item -ItemType Directory -Path $fixtureRoot -Force
    [IO.File]::WriteAllText($definitionPath, 'public sealed class Foo { }', [Text.UTF8Encoding]::new($false))
    $content = @'
Foo FooBar Foo1 _Foo XFoo "Foo" // Foo
IThing IThing2 (IThing)
ÅContract XÅContract éÅContract
'@
    [IO.File]::WriteAllText($consumerPath, $content, [Text.UTF8Encoding]::new($false))
    $names = @('Foo', 'FooBar', 'IThing', 'ÅContract')

    $actualResult = @(& (Join-Path $PSScriptRoot 'Invoke-LlmWikiContractReferenceExtractor.ps1') `
        -RepositoryRoot $repositoryRoot `
        -Path @($definitionRelative, $consumerRelative) `
        -Name $names)
    $actualConsumer = @($actualResult | Where-Object path -eq $consumerRelative)[0]
    $actualCounts = @{}
    foreach ($reference in @($actualConsumer.references)) { $actualCounts[[string]$reference.name] = [int]$reference.count }

    $alternation = @($names | Sort-Object Length -Descending | ForEach-Object { [regex]::Escape($_) }) -join '|'
    $expectedCounts = @{}
    foreach ($group in @([regex]::Matches($content, "(?<![A-Za-z0-9_])(?<name>$alternation)(?![A-Za-z0-9_])") | Group-Object { $_.Groups['name'].Value })) {
        $expectedCounts[$group.Name] = $group.Count
    }
    foreach ($name in $names) {
        if ([int]$actualCounts[$name] -ne [int]$expectedCounts[$name]) {
            throw "Compiled reference count for '$name' differs from the compatibility regex: actual=$($actualCounts[$name]), expected=$($expectedCounts[$name])."
        }
    }

    $contracts = @(
        [pscustomobject][ordered]@{ name = 'Foo'; roles = @('Request'); kinds = @('class'); areas = @('FoodDiary'); definitionPaths = @($definitionRelative); ambiguous = $false }
        [pscustomobject][ordered]@{ name = 'FooBar'; roles = @('Response'); kinds = @('class'); areas = @('FoodDiary'); definitionPaths = @('Contracts/FooBar.cs'); ambiguous = $false }
        [pscustomobject][ordered]@{ name = 'IThing'; roles = @('Other'); kinds = @('interface'); areas = @('FoodDiary'); definitionPaths = @('Contracts/IThing.cs'); ambiguous = $false }
        [pscustomobject][ordered]@{ name = 'ÅContract'; roles = @('Command'); kinds = @('class'); areas = @('FoodDiary'); definitionPaths = @('Contracts/Unicode.cs'); ambiguous = $false }
    )
    $compiledIndex = & (Join-Path $PSScriptRoot 'Invoke-LlmWikiContractReferenceExtractor.ps1') `
        -RepositoryRoot $repositoryRoot `
        -Path @($definitionRelative, $consumerRelative) `
        -Contract $contracts `
        -BuildBackendIndex
    $index = $compiledIndex.indexJson | ConvertFrom-Json
    if ($index.summary.contracts -ne 4 -or $index.summary.consumerEdges -ne 4) {
        throw "Compiled backend fixture summary is incorrect: contracts=$($index.summary.contracts), edges=$($index.summary.consumerEdges)."
    }
    if (@($index.consumerEdges | Where-Object consumerPath -eq $definitionRelative).Count -ne 0) {
        throw 'Compiled backend index retained a reference from the contract definition file.'
    }
    $testEdge = [ordered]@{ contract = 'ReportingHandler'; definitionPaths = @('Modules/Reader/Application/ReportingHandler.cs'); consumerPath = 'Modules/Reader/tests/ReportingTests.cs'; isTest = $true }
    $filtered = & (Join-Path $PSScriptRoot 'Invoke-LlmWikiContractReferenceExtractor.ps1') -RepositoryRoot $repositoryRoot -Path @($consumerRelative) -Contract $contracts -ReferencePaths @{Foo = @($definitionRelative); FooBar = @($consumerRelative)} -HandlerTestEdges @($testEdge) -BuildBackendIndex
    $filteredIndex = $filtered.indexJson | ConvertFrom-Json
    if ($filteredIndex.summary.consumerEdges -ne 3 -or $filteredIndex.consumerEdges.contract -contains 'Foo') {
        throw 'Compiled scanner failed to restrict supplemental references to eligible paths.'
    }
    if ($filteredIndex.summary.contracts -ne 4 -or $filteredIndex.summary.testConsumerEdges -ne 0 -or
        @($filteredIndex.handlerTestEdges).Count -ne 1 -or
        ($filteredIndex.handlerTestEdges[0] | ConvertTo-Json -Compress) -cne ($testEdge | ConvertTo-Json -Compress)) {
        throw 'Compiled scanner merged test-only handler references into the contract index or dropped them.'
    }
    Test-SupplementalContractDiscovery

    & (Join-Path $PSScriptRoot 'Build-LlmWikiBackendContractIndex.ps1') -Check -RequireCompiledScanner
    if (-not $?) { throw 'Repository backend-contract index did not match the compiled scanner output.' }
    Write-Host 'Contract-reference extractor regression passed: compatibility counts, canonical index, definition exclusion, and repository equivalence are exact.'
} finally {
    Remove-Item -LiteralPath $fixtureRoot -Recurse -Force -ErrorAction SilentlyContinue
}
