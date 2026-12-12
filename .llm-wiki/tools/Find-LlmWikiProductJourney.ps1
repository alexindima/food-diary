[CmdletBinding()]
param(
    [string]$Query,
    [string[]]$ChangedPath,
    [ValidateRange(1, 50)]
    [int]$Limit = 12,
    [switch]$FailOnNone,
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text'
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$catalogPath = Join-Path $wikiRoot 'knowledge/product-journeys.json'
if (-not (Test-Path -LiteralPath $catalogPath -PathType Leaf)) {
    throw "Product journey catalog is absent: $catalogPath"
}
$catalog = Get-Content -LiteralPath $catalogPath -Raw | ConvertFrom-Json
if ([int]$catalog.schemaVersion -ne 1) { throw 'Unsupported product journey catalog schema.' }

$paths = @($ChangedPath | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | ForEach-Object { $_.Replace('\', '/') } | Sort-Object -Unique)
$queryText = [string]$Query
$normalizedQuery = $queryText.ToLowerInvariant().Replace('ё', 'е')
$assessmentDimensionCount = @(
    [regex]::Matches($normalizedQuery, '\b(correctness|reliability|concurrency|architecture|privacy|security|ci|operations|operational|project|repository|cross-layer|system-wide)\b|корректност|над[её]жност|конкурент|архитектур|приватност|конфиденциальност|безопасност|уязвимост|операц|проект|репозитор') |
        ForEach-Object Value |
        Sort-Object -Unique
).Count
$explicitRepositoryWideIntent = $normalizedQuery -match '\b(entire|whole)\s+(project|repository|codebase)\b|\brepository-wide\b|всего\s+проекта|всей\s+кодовой\s+базы'
$repositoryAssessment = $normalizedQuery -match '\b(audit|assessment|evaluate|review)\b|аудит|оцен' -and
    ($assessmentDimensionCount -ge 3 -or ($explicitRepositoryWideIntent -and $assessmentDimensionCount -ge 2))
$journeyMatches = [Collections.Generic.List[object]]::new()
function Test-QueryPhrase([string]$Text, [string]$Phrase) {
    if ([string]::IsNullOrWhiteSpace($Phrase) -or -not $Text.Contains($Phrase, [StringComparison]::OrdinalIgnoreCase)) { return $false }
    $pattern = '(?<![\p{L}\p{Nd}])' + [regex]::Escape($Phrase) + '(?![\p{L}\p{Nd}])'
    return [regex]::IsMatch($Text, $pattern, 'IgnoreCase, CultureInvariant')
}
$moduleManifestPath = Join-Path $wikiRoot '../docs/architecture/backend-modules.json'
$explicitModules = @()
if ($paths.Count -and $queryText -and (Test-Path -LiteralPath $moduleManifestPath -PathType Leaf)) {
    $moduleManifest = Get-Content -LiteralPath $moduleManifestPath -Raw | ConvertFrom-Json
    $explicitModules = @($moduleManifest.modules.PSObject.Properties.Name | Where-Object {
        Test-QueryPhrase $queryText ([string]$_)
    })
}
foreach ($journey in @($catalog.journeys)) {
    $matchedAliases = @(if ($normalizedQuery) {
        $journey.aliases | Where-Object {
            Test-QueryPhrase $normalizedQuery (([string]$_).ToLowerInvariant().Replace('ё', 'е'))
        } | Sort-Object -Unique
    })
    $matchedPaths = @($paths | Where-Object {
        $candidate = $_
        @($journey.pathPatterns | Where-Object { $candidate -match [string]$_ }).Count -gt 0
    })
    $idMatch = (Test-QueryPhrase $queryText ([string]$journey.id)) -or
        (Test-QueryPhrase $queryText ([string]$journey.title))
    if ($explicitModules.Count -gt 0 -and $matchedAliases.Count -eq 0 -and -not $idMatch) {
        $matchedPaths = @($matchedPaths | Where-Object {
            $matchedPath = [string]$_
            @($explicitModules | Where-Object { $matchedPath.Contains([string]$_, [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
        })
    }
    $score = ($matchedAliases.Count * 20) + ($matchedPaths.Count * 15) + $(if ($idMatch) { 40 } else { 0 })
    if ($score -gt 0) {
        $journeyMatches.Add([pscustomobject][ordered]@{
            id = [string]$journey.id
            title = [string]$journey.title
            risk = [string]$journey.risk
            score = $score
            matchedAliases = @($matchedAliases)
            matchedPaths = @($matchedPaths)
            scenarios = @($journey.scenarios)
            requiredReviewAreas = @($journey.requiredReviewAreas)
            evidenceHints = @($journey.evidenceHints)
            provenance = '.llm-wiki/knowledge/product-journeys.json'
        })
    }
}
$selectionMode = 'matched'
if ($repositoryAssessment) {
    $selectionMode = 'repository-assessment-sample'
    foreach ($journey in @($catalog.journeys | Sort-Object @{ Expression = { if ([string]$_.risk -eq 'critical') { 0 } else { 1 } } }, id)) {
        if (@($journeyMatches | Where-Object id -eq ([string]$journey.id)).Count -gt 0) { continue }
        $journeyMatches.Add([pscustomobject][ordered]@{
            id = [string]$journey.id
            title = [string]$journey.title
            risk = [string]$journey.risk
            score = $(if ([string]$journey.risk -eq 'critical') { 10 } else { 5 })
            matchedAliases = @()
            matchedPaths = @()
            scenarios = @($journey.scenarios)
            requiredReviewAreas = @($journey.requiredReviewAreas)
            evidenceHints = @($journey.evidenceHints)
            selectionReason = 'representative-repository-assessment-coverage'
            provenance = '.llm-wiki/knowledge/product-journeys.json'
        })
    }
}
$ordered = @($journeyMatches | Sort-Object @{ Expression = 'score'; Descending = $true }, id | Select-Object -First $Limit)
$result = [pscustomobject][ordered]@{
    schemaVersion = 1
    authority = [string]$catalog.authority
    query = $queryText
    changedPaths = $paths
    selectionMode = $selectionMode
    matchCount = $ordered.Count
    journeys = $ordered
    note = 'Journey matches are reviewed navigation and test-scope evidence. Confirm runtime behavior in source and tests.'
}
if ($Format -eq 'Json') {
    $result | ConvertTo-Json -Depth 12
} else {
    Write-Host "Product journeys: $($result.matchCount) match(es)"
    foreach ($journey in $ordered) {
        Write-Host " - $($journey.id) [$($journey.risk), score=$($journey.score)]: $($journey.title)"
        Write-Host "   Scenarios: $($journey.scenarios -join ', ')"
        Write-Host "   Reviews: $($journey.requiredReviewAreas -join ', ')"
        if ($journey.matchedPaths.Count -gt 0) { Write-Host "   Paths: $($journey.matchedPaths -join ', ')" }
    }
    Write-Host $result.note
}
if ($FailOnNone -and $ordered.Count -eq 0) { exit 1 }
