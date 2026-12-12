[CmdletBinding()]
param([switch]$Check)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiSourceInventory.ps1')
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
$outputPath = Join-Path $wikiRoot 'generated/domain-data-index.json'

function ConvertTo-RepositoryPath([string]$Path) {
    [System.IO.Path]::GetFullPath($Path).Substring($repositoryRoot.Length + 1).Replace('\', '/')
}

function Get-Area([string]$Path) {
    if ($Path -match '^Services/MailInbox/') { return 'MailInbox' }
    if ($Path -match '^Services/MailRelay/') { return 'MailRelay' }
    return 'FoodDiary'
}

$moduleDomainRoots = @(
    Get-ChildItem -LiteralPath (Join-Path $repositoryRoot 'Modules') -Directory |
        ForEach-Object {
            $domainRoot = Join-Path $_.FullName 'Domain'
            if (Test-Path -LiteralPath $domainRoot -PathType Container) {
                ConvertTo-RepositoryPath $domainRoot
            }
        } |
        Sort-Object
)
$domainRoots = @(
    'FoodDiary.Domain'
    $moduleDomainRoots
    'Services/MailInbox/FoodDiary.MailInbox.Domain'
    'Services/MailRelay/FoodDiary.MailRelay.Domain'
    'Shared/FoodDiary.Domain.Primitives'
)
$domainTypes = [System.Collections.Generic.List[object]]::new()
$invariants = [System.Collections.Generic.List[object]]::new()
$partialTypes = [Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
foreach ($root in $domainRoots) {
    $absoluteRoot = Join-Path $repositoryRoot $root
    if (-not (Test-Path -LiteralPath $absoluteRoot)) { continue }
    foreach ($file in Get-LlmWikiSourceFiles -RepositoryRoot $absoluteRoot -Filter '*.cs' -ExcludedDirectory @('bin', 'obj') | Sort-Object FullName) {
        $content = [System.IO.File]::ReadAllText($file.FullName)
        $path = ConvertTo-RepositoryPath $file.FullName
        foreach ($match in [regex]::Matches($content, '(?m)^\s*public\s+(?<modifiers>(?:(?:sealed|abstract|closed|readonly|static|partial)\s+)*)(?<kind>class|record(?:\s+(?:class|struct))?|struct|enum|union)\s+(?<name>[A-Za-z_][A-Za-z0-9_]*)')) {
            $kind = $match.Groups['kind'].Value
            $role = if ($path -match '/Entities/') { 'entity' } elseif ($path -match '/ValueObjects/') { 'value-object' } elseif ($kind -eq 'enum') { 'enum' } else { 'domain-type' }
            $type = [pscustomobject]@{
                area = Get-Area $path
                name = $match.Groups['name'].Value
                role = $role
                path = $path
                line = 1 + [regex]::Matches($content.Substring(0, $match.Groups['name'].Index), "`n").Count
            }
            # Anchor a partial type on its namesake file, but keep guard evidence from every part.
            if ($match.Groups['modifiers'].Value -match '\bpartial\b') {
                $namespace = [regex]::Match($content, '(?m)^\s*namespace\s+([\w.]+)').Groups[1].Value
                $key = "$root|$namespace|$($type.name)"
                if ($partialTypes.ContainsKey($key)) {
                    if ($file.BaseName -ceq $type.name) {
                        $partialTypes[$key].path = $path
                        $partialTypes[$key].line = $type.line
                        $partialTypes[$key].role = $type.role
                    }
                    continue
                }
                $partialTypes[$key] = $type
            }
            $domainTypes.Add($type)
        }
        foreach ($match in [regex]::Matches($content, '(?m)(?:throw\s+new\s+(?<exception>[A-Za-z_][A-Za-z0-9_.<>]*)|(?<guard>\b(?:Argument(?:Null|OutOfRange)?Exception\.ThrowIf[A-Za-z]+|(?:[A-Za-z_]\w*)?Guard\.[A-Za-z_]\w*))\s*\()[^;\r\n]*(?:["''](?<message>[^"'']{4,})["''])?')) {
            $message = $match.Groups['message'].Value
            if ([string]::IsNullOrWhiteSpace($message)) { $message = $match.Value.Trim() }
            $invariants.Add([pscustomobject]@{
                area = Get-Area $path
                type = if ($match.Groups['exception'].Success) { $match.Groups['exception'].Value } else { $match.Groups['guard'].Value }
                message = $message
                path = $path
                line = 1 + [regex]::Matches($content.Substring(0, $match.Index), "`n").Count
            })
        }
    }
}

$persistence = [System.Collections.Generic.List[object]]::new()
$configurationFiles = @(
    Get-LlmWikiSourceFiles -RepositoryRoot $repositoryRoot -Filter '*Configuration.cs' `
        -ExcludedDirectory @('Migrations', 'node_modules', 'bin', 'obj', '.artifacts', 'TestResults') |
        Sort-Object FullName
)
foreach ($file in $configurationFiles) {
    $content = [System.IO.File]::ReadAllText($file.FullName)
    if ($content -notmatch 'IEntityTypeConfiguration|EntityTypeBuilder') { continue }
    $path = ConvertTo-RepositoryPath $file.FullName
    $entityMatch = [regex]::Match($content, '(?:IEntityTypeConfiguration|EntityTypeBuilder)<(?<entity>[A-Za-z_][A-Za-z0-9_.]*)>')
    if (-not $entityMatch.Success) { continue }
    $tableMatch = [regex]::Match($content, '\.ToTable\(\s*["''](?<table>[^"'']+)["'']')
    $indexes = @(
        [regex]::Matches($content, '\.HasIndex\(\s*(?<expression>[^\r\n;]+)') |
            ForEach-Object { $_.Groups['expression'].Value.Trim() } |
            Sort-Object -Unique
    )
    $relationships = @(
        [regex]::Matches($content, '\.(?<kind>HasOne|HasMany)\s*(?:<(?<target>[^>]+)>)?\s*\(\s*(?<expression>[^\r\n;]*)') |
            ForEach-Object {
                [pscustomobject]@{
                    kind = $_.Groups['kind'].Value
                    target = $_.Groups['target'].Value.Trim()
                    expression = $_.Groups['expression'].Value.Trim()
                }
            }
    )
    $persistence.Add([pscustomobject]@{
        area = Get-Area $path
        entity = $entityMatch.Groups['entity'].Value
        table = if ($tableMatch.Success) { $tableMatch.Groups['table'].Value } else { $null }
        indexes = $indexes
        relationships = $relationships
        path = $path
    })
}

$result = [ordered]@{
    schemaVersion = 1
    summary = [ordered]@{
        domainTypes = $domainTypes.Count
        entities = @($domainTypes | Where-Object role -eq 'entity').Count
        valueObjects = @($domainTypes | Where-Object role -eq 'value-object').Count
        invariants = $invariants.Count
        persistenceMappings = $persistence.Count
        indexes = @($persistence | ForEach-Object { $_.indexes }).Count
        relationships = @($persistence | ForEach-Object { $_.relationships }).Count
    }
    domainTypes = @($domainTypes | Sort-Object area, role, name, path)
    invariants = @($invariants | Sort-Object area, path, line)
    persistenceMappings = @($persistence | Sort-Object area, entity, path)
}
$jsonText = ($result | ConvertTo-Json -Depth 10).Replace("`r`n", "`n") + "`n"
if ($Check) {
    if (-not (Test-LlmWikiJsonEquivalent -ActualPath $outputPath -ExpectedJson $jsonText -Depth 10)) {
        Write-Host 'Domain/data index is stale. Run ./.llm-wiki/wiki.ps1 update.'
        exit 1
    }
    Write-Host "Domain/data index is current: $($result.summary.domainTypes) domain types, $($result.summary.persistenceMappings) mappings."
    exit 0
}
Write-LlmWikiTextFileAtomically -Path $outputPath -Content $jsonText
Write-Host 'Generated .llm-wiki/generated/domain-data-index.json.'
