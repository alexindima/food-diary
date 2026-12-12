[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Contract,
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text',
    [switch]$IncludeTests,
    [switch]$Fast,
    # Optional request-local source text; inventory still comes from current Git.
    [Collections.Generic.Dictionary[string, string]]$SourceTextByPath
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
$escapedContract = [regex]::Escape($Contract)
$sourcePaths = if ($Fast) {
    $graph = & (Join-Path $PSScriptRoot 'Manage-LlmWikiCodeGraph.ps1') -Action trace -Query $Contract -Limit 500 -Format Json | ConvertFrom-Json
    @(
        @($graph.symbols | ForEach-Object path) + @($graph.consumers | ForEach-Object path) |
            Where-Object { $_ -and $_ -match '\.cs$' } |
            Sort-Object -Unique
    )
} else {
    @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard', '--', '*.cs') -FailureMessage "Unable to search consumers of $Contract.")
}
$matchingSourceText = [Collections.Generic.Dictionary[string, string]]::new([StringComparer]::Ordinal)
$contractPattern = "\b$escapedContract\b"
$searchMatches = @(
    foreach ($path in $sourcePaths | Sort-Object -Unique) {
        $absolutePath = [IO.Path]::Combine($repositoryRoot, $path)
        if (-not [IO.File]::Exists($absolutePath)) { continue }
        $sourceKey = $path.Replace('\', '/')
        $text = if ($null -ne $SourceTextByPath -and $SourceTextByPath.ContainsKey($sourceKey)) {
            $SourceTextByPath[$sourceKey]
        } else { [IO.File]::ReadAllText($absolutePath) }
        if ($text -notmatch $contractPattern) { continue }
        $matchingSourceText[$path.Replace('\', '/')] = $text
        $lineNumber = 0
        # Most sources do not contain this contract. Preserve ReadLines newline
        # behavior only for matching files, then reuse their captured text below.
        $reader = [IO.StringReader]::new($text)
        try {
            while ($null -ne ($line = $reader.ReadLine())) {
                $lineNumber++
                if ($line -match $contractPattern) { "$path`:$lineNumber`:$line" }
            }
        } finally { $reader.Dispose() }
    }
)

$testPathPattern = '(^|/)tests?/|\.Tests?/'
$referenceLines = @{}
$declarations = [ordered]@{}
foreach ($entry in $searchMatches) {
    $path, $lineNumber, $sourceLine = $entry -split ':', 3
    if (-not $referenceLines.ContainsKey($path)) { $referenceLines[$path] = [int]$lineNumber }
    if ($path -notmatch $testPathPattern -and $sourceLine -notmatch '^\s*(?://|/\*|\*)' -and
        $sourceLine -cmatch "\b(?:interface|class|record(?:\s+(?:class|struct))?|struct|enum)\s+$escapedContract\b") {
        $declarations[$path] = [int]$lineNumber
    }
}
$declarationPaths = @($declarations.Keys)
$status = if ($declarationPaths.Count -eq 0) { 'not-found' } elseif ($declarationPaths.Count -gt 1) { 'ambiguous' } else { 'resolved' }
$declarationPath = if ($status -eq 'resolved') { $declarationPaths[0] } else { $null }
$owningAssembly = 'not-found'
if ($declarationPath) {
    $directory = [IO.Path]::GetDirectoryName((Join-Path $repositoryRoot $declarationPath))
    while ($directory) {
        $projects = @(Get-ChildItem -LiteralPath $directory -Filter '*.csproj' -File | Sort-Object Name)
        if ($projects.Count -gt 1) { throw "Contract project ownership is ambiguous: $declarationPath" }
        if ($projects.Count -eq 1) {
            $project = [xml][IO.File]::ReadAllText($projects[0].FullName)
            $assemblyNames = @($project.SelectNodes('//*[local-name()="AssemblyName"]') | ForEach-Object InnerText | Where-Object { $_ } | Sort-Object -Unique)
            if ($assemblyNames.Count -gt 1) { throw "Contract assembly ownership is conditional: $declarationPath" }
            $owningAssembly = if ($assemblyNames.Count -eq 1) { $assemblyNames[0] } else { $projects[0].BaseName }
            break
        }
        if ($directory -eq $repositoryRoot) { break }
        $directory = [IO.Path]::GetDirectoryName($directory)
    }
}
$abstractionOwned = $owningAssembly -match '\.(Abstractions|Contracts)$'
$declarationText = if ($declarationPath) { $matchingSourceText[$declarationPath] } else { '' }
$methodDefinitions = @([regex]::Matches($declarationText, '(?m)^\s*(?<return>[^\r\n;()]+?)\s+(?<method>[A-Za-z_]\w*)\s*\(') | ForEach-Object {
    [pscustomobject]@{ name = $_.Groups['method'].Value; returns = $_.Groups['return'].Value.Trim() }
})

function Get-ModuleName([string]$Path) {
    $Path = ConvertTo-LlmWikiRepositoryPath $Path
    if ($Path -match '^Modules/([^/]+)/') { return $Matches[1] }
    if ($Path -match '^FoodDiary\.Application/([^/]+)/') { return $Matches[1] }
    if ($Path -match '^FoodDiary\.Application\.([^/]+)/') { return $Matches[1] }
    if ($Path -match '^([^/]+)/') { return $Matches[1] }
    return 'root'
}
$owningModule = if ($declarationPath) { Get-ModuleName $declarationPath } else { $null }
$userContract = $owningModule -eq 'Users' -and $Contract -in @('IUserContextService', 'IUserProfileReadService')
$consumerPaths = @($referenceLines.Keys | Where-Object {
    $_ -notin $declarationPaths -and ($IncludeTests -or $_ -notmatch $testPathPattern)
} | Sort-Object -Unique)
$consumers = @(foreach ($path in $consumerPaths) {
    $text = $matchingSourceText[$path]
    $variableNames = @([regex]::Matches($text, "\b$escapedContract\s+(?<name>[A-Za-z_]\w*)") | ForEach-Object { $_.Groups['name'].Value } | Sort-Object -Unique)
    $methods = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($variable in $variableNames) {
        foreach ($methodMatch in [regex]::Matches($text, "\b$([regex]::Escape($variable))\.(?<method>[A-Za-z_]\w*)\s*\(")) {
            [void]$methods.Add($methodMatch.Groups['method'].Value)
        }
    }
    $methodList = @($methods | Sort-Object)
    $returnedData = @($methodDefinitions | Where-Object name -in $methodList | ForEach-Object returns | Sort-Object -Unique)
    $module = Get-ModuleName $path
    $usesAggregate = $userContract -and @($returnedData -match '(^|[<, ])User([>, ]|$)').Count -gt 0
    $mutation = $userContract -and 'UpdateUserAsync' -in $methodList
    $composition = $path -match 'DependencyInjection|Initializer|(?:ModuleRegistration|Program)\.cs$'
    $isTest = $path -match $testPathPattern
    $replacement = if ($mutation) { "$module-specific user mutation capability (do not expose the User aggregate)" }
        elseif ($usesAggregate) { "$module-specific profile/read projection containing only consumed fields" }
        else { $null }
    [pscustomobject][ordered]@{
        consumer = $module
        path = $path
        line = $referenceLines[$path]
        isTest = $isTest
        methods = $methodList
        returnedData = $returnedData
        owningAssembly = $owningAssembly
        access = if ($mutation) { 'mutation' } elseif ($usesAggregate) { 'aggregate-read' } elseif ($userContract) { 'narrow-read-or-access' } else { 'unclassified' }
        extractionSafe = $userContract -and $abstractionOwned -and -not $usesAggregate -and -not $mutation -and $methodList.Count -gt 0
        replacementContract = $replacement
        compositionRegistration = $composition
    }
})
$production = @($consumers | Where-Object { -not $_.isTest })
$business = @($production | Where-Object { -not $_.compositionRegistration -and $_.methods.Count -gt 0 })
$external = @($business | Where-Object { $owningModule -and $_.consumer -ne $owningModule -and $_.path -match '^(Modules/|FoodDiary\.Application[./])' })

$result = [pscustomobject][ordered]@{
    schemaVersion = 1
    mode = $(if ($Fast) { 'sqlite-graph-prefilter' } else { 'repository-scan' })
    contract = $Contract
    status = $status
    owningModule = $owningModule
    declarationPaths = $declarationPaths
    declarationPath = $declarationPath
    declarationLine = if ($declarationPath) { $declarations[$declarationPath] } else { $null }
    owningAssembly = $owningAssembly
    methods = $methodDefinitions
    consumers = @($consumers)
    readiness = [pscustomobject][ordered]@{
        productionConsumers = $production.Count
        businessConsumers = $business.Count
        compositionRegistrations = @($production | Where-Object compositionRegistration).Count
        internalOwnerConsumers = @($production | Where-Object { $owningModule -and $_.consumer -eq $owningModule -and -not $_.compositionRegistration }).Count
        externalModuleConsumers = $external.Count
        externalModules = @($external | ForEach-Object consumer | Sort-Object -Unique)
        emptyReferenceMatches = @($production | Where-Object { -not $_.compositionRegistration -and $_.methods.Count -eq 0 }).Count
        abstractionOwned = $abstractionOwned
        userAccessAnalysis = $userContract
        aggregateConsumers = @($production | Where-Object access -eq 'aggregate-read').Count
        mutationConsumers = @($production | Where-Object access -eq 'mutation').Count
        extractionSafeConsumers = @($production | Where-Object extractionSafe).Count
        blockers = @(
            if ($status -eq 'not-found') { 'No declaration found in the scanned sources.' }
            elseif ($status -eq 'ambiguous') { 'Multiple declarations match. Inspect the candidate paths before attributing consumers.' }
            elseif ($owningAssembly -eq 'not-found') { 'No owning project found for the declaration.' }
            elseif (-not $abstractionOwned) { "Contract is owned by implementation assembly $owningAssembly." }
            if (@($production | Where-Object { $_.access -in @('aggregate-read', 'mutation') }).Count) { 'Consumers depend on the User aggregate or aggregate mutation.' }
        )
    }
}

if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 8; exit 0 }
Write-Host "Contract extraction readiness: $Contract"
Write-Host "Discovery: $($result.mode)"
Write-Host "Declaration: $status ($owningAssembly)"
foreach ($candidate in $declarationPaths) { Write-Host "  $candidate#L$($declarations[$candidate])" }
if ($owningModule) { Write-Host "Owner $owningModule. External module calls found in $($result.readiness.externalModules -join ', ')." }
Write-Host "Consumers: $($result.readiness.productionConsumers); business=$($result.readiness.businessConsumers); external=$($result.readiness.externalModuleConsumers); owner-internal=$($result.readiness.internalOwnerConsumers); composition=$($result.readiness.compositionRegistrations); empty=$($result.readiness.emptyReferenceMatches)"
if ($userContract) { Write-Host "Extraction blockers: aggregate=$($result.readiness.aggregateConsumers); mutation=$($result.readiness.mutationConsumers); extraction-safe=$($result.readiness.extractionSafeConsumers)" }
foreach ($blocker in $result.readiness.blockers) { Write-Host "BLOCKER: $blocker" }
foreach ($consumer in $result.consumers) {
    Write-Host "- $($consumer.consumer): $($consumer.methods -join ', ') -> $($consumer.returnedData -join ', ') [$($consumer.access)]"
    Write-Host "  $($consumer.path)#L$($consumer.line)"
    if ($consumer.replacementContract) { Write-Host "  Replace with: $($consumer.replacementContract)" }
}
