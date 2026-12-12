[CmdletBinding()]
param(
    [switch]$Check,
    [switch]$ReuseUnchangedCheck,
    [switch]$RequireCompiledScanner,
    [switch]$DisableCompiledScanner
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiIndexCache.ps1')
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
$symbolIndex = Get-Content -LiteralPath (Join-Path $wikiRoot 'generated/csharp-symbol-index.json') -Raw | ConvertFrom-Json
$outputPath = Join-Path $wikiRoot 'generated/backend-contract-index.json'
$cachePath = Join-Path $repositoryRoot '.artifacts/llm-wiki/index-cache/backend-contract-index.json'
$cacheInputs = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard', '--', '*.cs') -FailureMessage 'Unable to enumerate backend-contract cache inputs.')
$cacheInputs = @($cacheInputs | Where-Object { $_ -notmatch '(^|[\/])\.llm-wiki[\/]tools[\/]' -and $_ -notmatch '[\/](node_modules|bin|obj|Migrations|\.artifacts|TestResults)[\/]' -and $_ -notmatch '\.(Designer|g)\.cs$' }) + @(
    '.llm-wiki/generated/csharp-symbol-index.json'
    '.llm-wiki/tools/Build-LlmWikiBackendContractIndex.ps1'
    '.llm-wiki/tools/Invoke-LlmWikiContractReferenceExtractor.ps1'
    '.llm-wiki/tools/contract-reference-extractor/LlmWiki.ContractReferenceExtractor.csproj'
    '.llm-wiki/tools/contract-reference-extractor/Program.cs'
    '.llm-wiki/tools/LlmWikiJson.ps1'
    '.llm-wiki/tools/LlmWikiIndexCache.ps1'
)
$inputFingerprint = Get-LlmWikiIndexInputFingerprint $repositoryRoot $cacheInputs
if ($ReuseUnchangedCheck -and (Test-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint)) { Write-Host 'Backend contract index cache hit: inputs, generator, and output are unchanged.'; exit 0 }

function Get-Area([string]$Path) {
    if ($Path -match '^Services/MailInbox/') { return 'MailInbox' }
    if ($Path -match '^Services/MailRelay/') { return 'MailRelay' }
    if ($Path -match '^Shared/') { return 'Shared' }
    return 'FoodDiary'
}

$sourcePaths = @(
    $cacheInputs |
        Where-Object {
            $_ -match '\.cs$' -and
            [IO.File]::Exists([IO.Path]::Combine($repositoryRoot, $_))
        } |
        Sort-Object -Unique
)

# Models, enums and value objects often share names with properties. Require a
# public declaration, the owner's namespace and a foreign production reference.
# Handler references are test-only evidence, kept distinct from contract tests.
function Get-SupplementalReferencePaths {
    $candidates = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
    $ambiguousHandlers = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $existing = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($item in $symbolIndex.symbols) {
        if ($item.kind -eq 'interface' -or $item.role -in @('Command', 'Query', 'Event', 'Request', 'Response')) {
            $null = $existing.Add($item.name)
        }
    }
    foreach ($item in $symbolIndex.symbols) {
        if ($existing.Contains($item.name)) { continue }
        $handler = $item.role -in @('CommandHandler', 'QueryHandler', 'Handler')
        if ($handler) {
            if ($item.path -notmatch '^Modules/[^/]+/Application/') { continue }
        } elseif ($item.path -notmatch '^Modules/[^/]+/(?:Contracts|Service\.Contracts|Application\.Abstractions|Domain\.Contracts|Presentation\.Contracts)/') {
            continue
        }
        $file = [IO.Path]::Combine($repositoryRoot, $item.path)
        if (-not [IO.File]::Exists($file)) { continue }
        $declaration = [IO.File]::ReadAllText($file)
        if (-not $handler -and $declaration -cnotmatch ('(?m)^public\s+(?:(?:sealed|abstract|closed|static|partial|readonly)\s+)*(?:class|struct|record(?:\s+(?:class|struct))?|enum|union)\s+' + [regex]::Escape($item.name) + '\b')) { continue }
        if ($declaration -cnotmatch '(?m)^\s*namespace\s+([\w.]+)\s*[;{]') { continue }
        if ($handler -and $candidates.ContainsKey($item.name) -and $candidates[$item.name].Declaration -cne $item.path) {
            $null = $ambiguousHandlers.Add($item.name)
        }
        $candidates[$item.name] = [pscustomobject]@{
            Namespace = $Matches[1]; Module = $item.path.Split('/')[1]; Handler = $handler; Declaration = $item.path
            Paths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
            External = $false
        }
    }
    $result = [pscustomobject]@{ ReferencePaths = @{}; HandlerTestEdges = @(); TextOnlyTestMentions = @() }
    $textOnly = [Collections.Generic.List[object]]::new()
    $tokens = [regex]::new('\b[A-Z]\w*\b(?!\s*:)', [Text.RegularExpressions.RegexOptions]::Compiled)
    $propertyType = [regex]::new('\b(?:double|decimal|int|long|string|bool|Guid)\??\s+\z')
    $imports = [regex]::new('(?m)^\s*(?:(?:global\s+)?using|namespace)\s+(?:global::)?([\w.]+)\s*[;{]')
    $trivia = [regex]::new('(?s)/\*.*?\*/|//[^\r\n]*|""".*?"""|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"')
    foreach ($path in $sourcePaths) {
        $isTest = $path -match '(^|/)(tests|[^/]+\.Tests)/' -or $path -match 'Tests?\.cs$'
        if (-not $isTest -and $path -notmatch '^(?:Modules/[^/]+|FoodDiary\.(?:JobManager|ReadModel\.Composition|Web\.Api|Initializer|Presentation\.Api|Infrastructure)|Shared/[^/]+)/') { continue }
        $content = [IO.File]::ReadAllText([IO.Path]::Combine($repositoryRoot, $path))
        $body = $trivia.Replace($content, ' ')
        if ($isTest -and $body.Length -ne $content.Length) {
            # Keep text references in the full inventory for architecture and
            # snapshot tests. They are not direct examples of using the type.
            $mentions = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
            foreach ($token in [regex]::Matches($content, '\b[A-Z]\w*\b')) {
                if ($existing.Contains($token.Value)) { $null = $mentions.Add($token.Value) }
            }
            foreach ($token in [regex]::Matches($body, '\b[A-Z]\w*\b')) { $null = $mentions.Remove($token.Value) }
            foreach ($symbol in $mentions) {
                $textOnly.Add([ordered]@{ contract = $symbol; consumerPath = $path })
            }
        }
        $namespaces = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($import in $imports.Matches($body)) { $null = $namespaces.Add($import.Groups[1].Value) }
        foreach ($mention in $tokens.Matches($body)) {
            $candidate = $candidates[$mention.Value]
            if ($null -eq $candidate) { continue }
            if (($candidate.Handler -and -not $isTest) -or $candidate.Paths.Contains($path)) { continue }
            if (-not $body.Contains($candidate.Namespace + '.' + $mention.Value) -and
                (-not $namespaces.Contains($candidate.Namespace) -or ($mention.Index -gt 0 -and $body[$mention.Index - 1] -eq '.') -or
                    $propertyType.IsMatch($body.Substring([Math]::Max(0, $mention.Index - 32), [Math]::Min(32, $mention.Index))))) { continue }
            $null = $candidate.Paths.Add($path)
            if ($candidate.Handler -or (-not $isTest -and -not $path.StartsWith("Modules/$($candidate.Module)/", [StringComparison]::Ordinal))) {
                $candidate.External = $true
            }
        }
    }
    $result.TextOnlyTestMentions = @($textOnly | Sort-Object contract, consumerPath)
    # Handlers are implementation details. Their test references are already
    # scoped by namespace and test path, so keep them out of both contract
    # scanners and all public-contract counts and impact calculations.
    $result.HandlerTestEdges = @(
        foreach ($name in @($candidates.Keys | Sort-Object)) {
            $candidate = $candidates[$name]
            if (-not $candidate.External) { continue }
            if (-not $candidate.Handler) {
                $result.ReferencePaths[$name] = $candidate.Paths
                continue
            }
            if ($ambiguousHandlers.Contains($name)) { continue }
            foreach ($testPath in @($candidate.Paths | Sort-Object)) {
                [pscustomobject][ordered]@{
                    contract = $name
                    definitionPaths = @($candidate.Declaration)
                    consumerPath = $testPath
                    isTest = $true
                }
            }
        }
    )
    return $result
}

$supplemental = Get-SupplementalReferencePaths
$referencePaths = $supplemental.ReferencePaths
$contractSymbols = @(
    $symbolIndex.symbols |
        Where-Object {
            $_.role -in @('Command', 'Query', 'Event', 'Request', 'Response') -or
            $_.kind -eq 'interface' -or $referencePaths.ContainsKey($_.name)
        } |
        Sort-Object name, path
)
function Get-CollisionClassification([string]$Name, [object[]]$Definitions) {
    $definitionPaths = @($Definitions.path | Sort-Object -Unique)
    if ($Definitions.Count -le 1) { return 'unique' }
    if ($definitionPaths.Count -eq 1) { return 'same-file-overload-or-factory' }
    if ($Name -eq 'InitializerCommand' -and @($definitionPaths | Where-Object { $_ -notmatch '(?:^|/)FoodDiary\.(?:MailInbox\.|MailRelay\.)?Initializer/InitializerCommand\.cs$' }).Count -eq 0) {
        return 'service-local-initializer-contract'
    }
    return 'ambiguous'
}
$contracts = @(
    $contractSymbols |
        Group-Object name |
        ForEach-Object {
            $definitions = @($_.Group)
            $collisionClassification = Get-CollisionClassification $_.Name $definitions
            [pscustomobject]@{
                name = $_.Name
                roles = @($definitions.role | Sort-Object -Unique)
                kinds = @($definitions.kind | Sort-Object -Unique)
                areas = @($definitions.path | ForEach-Object { Get-Area $_ } | Sort-Object -Unique)
                definitionPaths = @($definitions.path | Sort-Object -Unique)
                ambiguous = $collisionClassification -eq 'ambiguous'
                collisionClassification = $collisionClassification
            }
        } |
        Sort-Object name
)
$contractsByName = @{}
foreach ($contract in $contracts) { $contractsByName[$contract.name] = $contract }

$consumerEdges = [System.Collections.Generic.List[object]]::new()

function Add-ConsumerEdges([string]$Path, [object[]]$Reference) {
    foreach ($item in $Reference) {
        $contract = $contractsByName[[string]$item.name]
        if ($path -in @($contract.definitionPaths)) { continue }
        if ($referencePaths.ContainsKey($contract.name) -and -not $referencePaths[$contract.name].Contains($Path)) { continue }
        $consumerEdges.Add([pscustomobject]@{
            contract = $contract.name
            roles = $contract.roles
            definitionPaths = $contract.definitionPaths
            consumerArea = Get-Area $Path
            consumerPath = $Path
            isTest = $Path -match '(^|/)(tests|[^/]+\.Tests)/' -or $Path -match 'Tests?\.cs$'
            referenceCount = [int]$item.count
        })
    }
}

$scannerMode = 'powershell-regex-fallback'
$compiledIndex = $null
if (-not $DisableCompiledScanner) {
    try {
        $compiledIndex = & (Join-Path $PSScriptRoot 'Invoke-LlmWikiContractReferenceExtractor.ps1') `
            -RepositoryRoot $repositoryRoot `
            -Path $sourcePaths `
            -ReferencePaths $referencePaths `
            -HandlerTestEdges $supplemental.HandlerTestEdges `
            -TextOnlyTestMentions $supplemental.TextOnlyTestMentions `
            -Contract $contracts `
            -BuildBackendIndex
        $scannerMode = 'compiled-aho-corasick'
    } catch {
        if ($RequireCompiledScanner) { throw }
        Write-Warning "Compiled contract-reference scanner failed; using the exact PowerShell regex fallback. $($_.Exception.Message)"
    }
}

if ($null -ne $compiledIndex) {
    $jsonText = [string]$compiledIndex.indexJson
    $contractCount = [int]$compiledIndex.contracts
    $consumerEdgeCount = [int]$compiledIndex.consumerEdges
} else {
    $nameAlternation = @($contracts.name | Sort-Object Length -Descending | ForEach-Object { [regex]::Escape($_) }) -join '|'
    $contractReferenceRegex = [regex]::new(
        "(?<![A-Za-z0-9_])(?<name>$nameAlternation)(?![A-Za-z0-9_])",
        [Text.RegularExpressions.RegexOptions]::CultureInvariant,
        [TimeSpan]::FromSeconds(10))
    foreach ($path in $sourcePaths) {
        $content = [System.IO.File]::ReadAllText([IO.Path]::Combine($repositoryRoot, $path))
        $references = @(
            $contractReferenceRegex.Matches($content) |
                Group-Object { $_.Groups['name'].Value } |
                ForEach-Object { [pscustomobject]@{ name = $_.Name; count = $_.Count } }
        )
        Add-ConsumerEdges $path $references
    }
    $result = [ordered]@{
        schemaVersion = 1
        summary = [ordered]@{
            contracts = $contracts.Count
            ambiguousContracts = @($contracts | Where-Object ambiguous).Count
            consumerEdges = $consumerEdges.Count
            productionConsumerEdges = @($consumerEdges | Where-Object { -not $_.isTest }).Count
            testConsumerEdges = @($consumerEdges | Where-Object isTest).Count
            consumedContracts = @($consumerEdges.contract | Sort-Object -Unique).Count
            unconsumedContracts = @($contracts | Where-Object { $_.name -notin @($consumerEdges.contract) }).Count
        }
        contracts = $contracts
        consumerEdges = @($consumerEdges | Sort-Object contract, isTest, consumerPath)
        handlerTestEdges = $supplemental.HandlerTestEdges
        textOnlyTestMentions = $supplemental.TextOnlyTestMentions
    }
    $jsonText = ConvertTo-LlmWikiCanonicalJson $result -Depth 10
    $contractCount = $result.summary.contracts
    $consumerEdgeCount = $result.summary.consumerEdges
}
if ($Check) {
    if (-not (Test-LlmWikiTextEquivalent -ActualPath $outputPath -ExpectedText $jsonText) -and
        -not (Test-LlmWikiJsonEquivalent -ActualPath $outputPath -ExpectedJson $jsonText -Depth 10)) {
        Write-Host 'Backend contract index is stale. Run ./.llm-wiki/wiki.ps1 update.'
        exit 1
    }
    Write-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint
    Write-Host "Backend contract index is current: $contractCount contracts, $consumerEdgeCount consumer edges; scanner=$scannerMode."
    exit 0
}
if (Test-LlmWikiTextEquivalent -ActualPath $outputPath -ExpectedText $jsonText) {
    Write-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint
    Write-Host 'Backend contract index unchanged; preserved byte-identical output.'
    exit 0
}
Write-LlmWikiTextFileAtomically -Path $outputPath -Content $jsonText
Write-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint
Write-Host 'Generated .llm-wiki/generated/backend-contract-index.json.'
