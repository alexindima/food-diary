[CmdletBinding()]
param([switch]$Check, [switch]$ReuseUnchangedCheck)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiIndexCache.ps1')
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
$outputPath = Join-Path $wikiRoot 'generated/frontend-contract-index.json'
$cachePath = Join-Path $repositoryRoot '.artifacts/llm-wiki/index-cache/frontend-contract-index.json'
$sourceInputs = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard', '--', ':(icase)FoodDiary.Web.Client/**/*.ts', ':(icase)FoodDiary.Web.Client/**/*.html', ':(icase)FoodDiary.Web.Client/**/*.scss', ':(icase)FoodDiary.Web.Client/**/*.css') -FailureMessage 'Unable to enumerate frontend-contract sources.')
$sourceInputs = @($sourceInputs | Where-Object { $_ -notmatch '[\/](node_modules|dist[^\/]*|coverage|\.angular)[\/]' -and [IO.File]::Exists((Join-Path $repositoryRoot $_)) })
$sdkManifestPaths = @('FoodDiary.Web.Client/api-sdk/scopes.json', 'FoodDiary.Web.Client/api-sdk/admin.scopes.json')
$sdkOperations = @{}
foreach ($manifest in $sdkManifestPaths) {
    $sdkManifestPath = Join-Path $repositoryRoot $manifest
    if (-not (Test-Path -LiteralPath $sdkManifestPath)) { continue }
    foreach ($sdkScope in @(Get-Content -LiteralPath $sdkManifestPath -Raw | ConvertFrom-Json)) {
        foreach ($sdkOperation in $sdkScope.operations.PSObject.Properties) {
            $sdkParts = $sdkOperation.Name.Split(' ', 2)
            $sdkOperations[[string]$sdkOperation.Value] = @{ method = $sdkParts[0]; url = $sdkParts[1] }
        }
    }
}
$cacheInputs = $sourceInputs + @('.llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1', '.llm-wiki/tools/LlmWikiJson.ps1', '.llm-wiki/tools/LlmWikiIndexCache.ps1', '.llm-wiki/tools/LlmWikiGitPaths.ps1')
foreach ($manifest in $sdkManifestPaths) {
    if (Test-Path -LiteralPath (Join-Path $repositoryRoot $manifest)) { $cacheInputs += $manifest }
}
$inputFingerprint = Get-LlmWikiIndexInputFingerprint $repositoryRoot $cacheInputs
if ($ReuseUnchangedCheck -and (Test-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint)) { Write-Host 'Frontend contract index cache hit: inputs, generator, and output are unchanged.'; exit 0 }

function ConvertTo-RepositoryPath {
    param([string]$Path)
    return [System.IO.Path]::GetFullPath($Path).Substring($repositoryRoot.Length + 1).Replace('\', '/')
}

function Get-Feature {
    param([string]$Path)
    $match = [regex]::Match($Path, '/features/(?<feature>[^/]+)/')
    if ($match.Success) { return $match.Groups['feature'].Value }
    if ($Path -match '/projects/(?<project>[^/]+)/') { return $Matches['project'] }
    if ($Path -match '/src/app/components/shared/') { return 'shared' }
    if ($Path -match '/src/app/components/(?<area>[^/]+)/') { return $Matches['area'] }
    return 'shell'
}

function Get-ApiCallOwner([string]$Content, [int]$Offset) {
    # Identify the member from its opener only. Defaults such as new Date()
    # or crypto.randomUUID() can contain any number of nested parentheses.
    # A field initializer must not inherit the preceding method.
    $members = [regex]::Matches($Content.Substring(0, $Offset),
        '(?m)^[ \t]*(?:public|protected|private)\s+(?:(?:async|override|static|readonly)\s+)*(?<name>[\w$]+)\s*(?:<[^>{};]+>)?(?<method>\s*\()?')
    if ($members.Count -eq 0) { return $null }
    $last = $members[$members.Count - 1]
    if ($last.Groups['method'].Success) { return $last.Groups['name'].Value }
    return $null
}

$components = [System.Collections.Generic.List[object]]::new()
$apiCalls = [System.Collections.Generic.List[object]]::new()
$translationUsage = [System.Collections.Generic.List[object]]::new()
$tsFiles = @(
    $sourceInputs | Where-Object { $_ -match '\.ts$' -and $_ -notmatch '\.(spec|test)\.ts$' } |
        ForEach-Object { [IO.FileInfo]::new((Join-Path $repositoryRoot $_)) } |
        Sort-Object { Get-LlmWikiOrdinalSortKey $_.FullName }
)

foreach ($file in $tsFiles) {
    $content = [System.IO.File]::ReadAllText($file.FullName)
    $path = ConvertTo-RepositoryPath $file.FullName
    $feature = Get-Feature $path
    $inheritsApiService = $content -match '\bclass\s+[A-Za-z_][A-Za-z0-9_]*\s+extends\s+ApiService\b'
    $baseUrlMatch = [regex]::Match($content, '(?m)\bbaseUrl\s*=\s*(?<value>[^;\r\n]+)')
    $baseUrlExpression = if ($baseUrlMatch.Success) { $baseUrlMatch.Groups['value'].Value.Trim() } else { $null }
    foreach ($sdkMatch in [regex]::Matches($content, '\bthis\.[A-Za-z_][A-Za-z0-9_]*\s*\.\s*client\s*\.\s*(?<operation>[A-Za-z_][A-Za-z0-9_]*)\s*\(')) {
        $sdkName = $sdkMatch.Groups['operation'].Value
        if (-not $sdkOperations.ContainsKey($sdkName)) { continue }
        $sdkOperation = $sdkOperations[$sdkName]
        $apiCalls.Add([pscustomobject]@{
            feature = $feature
            method = $sdkOperation.method
            responseType = $null
            urlExpression = $sdkOperation.url
            path = $path
            line = 1 + [regex]::Matches($content.Substring(0, $sdkMatch.Index), "`n").Count
            publicMethod = Get-ApiCallOwner $content $sdkMatch.Index
            transport = 'GeneratedApiClient'
            baseUrlExpression = $baseUrlExpression
            resolvedUrlExpression = $sdkOperation.url
        })
    }
    $componentMatch = [regex]::Match(
        $content,
        '(?ms)@Component\s*\(\s*\{(?<metadata>.*?)\}\s*\)\s*(?:export\s+)?(?:default\s+)?class\s+(?<class>[A-Za-z_][A-Za-z0-9_]*)')
    if ($componentMatch.Success) {
        $metadata = $componentMatch.Groups['metadata'].Value
        $selectorMatch = [regex]::Match($metadata, "selector\s*:\s*['""](?<value>[^'""]+)['""]")
        $templateMatch = [regex]::Match($metadata, "templateUrl\s*:\s*['""](?<value>[^'""]+)['""]")
        $templatePath = $null
        if ($templateMatch.Success) {
            $templateAbsolute = Join-Path $file.DirectoryName $templateMatch.Groups['value'].Value
            if (Test-Path -LiteralPath $templateAbsolute) { $templatePath = ConvertTo-RepositoryPath $templateAbsolute }
        }
        $styleUrls = [Collections.Generic.List[string]]::new()
        foreach ($match in [regex]::Matches($metadata, "\bstyleUrl\s*:\s*['""](?<value>[^'""]+)['""]")) { $styleUrls.Add($match.Groups['value'].Value) }
        foreach ($array in [regex]::Matches($metadata, '(?s)\bstyleUrls\s*:\s*\[(?<values>[^\]]*)\]')) {
            foreach ($match in [regex]::Matches($array.Groups['values'].Value, "['""](?<value>[^'""]+)['""]")) { $styleUrls.Add($match.Groups['value'].Value) }
        }
        $stylePaths = @($styleUrls | ForEach-Object {
            $absolute = [IO.Path]::GetFullPath((Join-Path $file.DirectoryName $_))
            $prefix = $repositoryRoot.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
            if ($absolute.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $absolute -PathType Leaf)) { ConvertTo-RepositoryPath $absolute }
        } | Sort-Object -Unique)
        $inputs = @(
            [regex]::Matches($content, '(?m)(?:readonly\s+)?(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:input|model)(?:\.required)?\s*(?:<(?<type>[^\r\n]+?)>)?\s*\(') |
                ForEach-Object {
                    [pscustomobject]@{
                        name = $_.Groups['name'].Value
                        type = $_.Groups['type'].Value
                        required = $_.Value -match '(?:input|model)\.required'
                    }
                }
        )
        $outputs = @(
            [regex]::Matches($content, '(?m)(?:readonly\s+)?(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*=\s*output\s*(?:<(?<type>[^\r\n]+?)>)?\s*\(') |
                ForEach-Object {
                    [pscustomobject]@{ name = $_.Groups['name'].Value; type = $_.Groups['type'].Value }
                }
            [regex]::Matches($content, '(?m)(?:readonly\s+)?(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*=\s*model(?:\.required)?\s*(?:<(?<type>[^\r\n]+?)>)?\s*\(') |
                ForEach-Object {
                    [pscustomobject]@{ name = $_.Groups['name'].Value + 'Change'; type = $_.Groups['type'].Value }
                }
        )
        $specPath = $file.FullName -replace '\.ts$', '.spec.ts'
        $components.Add([pscustomobject]@{
            class = $componentMatch.Groups['class'].Value
            selector = if ($selectorMatch.Success) { $selectorMatch.Groups['value'].Value } else { $null }
            feature = $feature
            path = $path
            templatePath = $templatePath
            stylePaths = $stylePaths
            inputs = $inputs
            outputs = $outputs
            specPath = if (Test-Path -LiteralPath $specPath) { ConvertTo-RepositoryPath $specPath } else { $null }
        })
    }

    foreach ($match in [regex]::Matches(
        $content,
        '(?m)\b(?:this\.)?(?:http|httpClient)\s*\.\s*(?<method>get|post|put|patch|delete)\s*(?:<(?<response>[^>]+)>)?\s*\(\s*(?<url>[^,\r\n\)]+)')) {
        $urlExpression = $match.Groups['url'].Value.Trim()
        $apiCalls.Add([pscustomobject]@{
            feature = $feature
            method = $match.Groups['method'].Value.ToUpperInvariant()
            responseType = $match.Groups['response'].Value.Trim()
            urlExpression = $urlExpression
            path = $path
            line = 1 + [regex]::Matches($content.Substring(0, $match.Index), "`n").Count
            publicMethod = Get-ApiCallOwner $content $match.Index
            transport = 'HttpClient'
            baseUrlExpression = $baseUrlExpression
            resolvedUrlExpression = $urlExpression
        })
    }

    if ($inheritsApiService) {
        foreach ($match in [regex]::Matches(
            $content,
            '(?m)\bthis\.(?<method>get|post|put|patch|delete)\s*(?:<(?<response>[^>]+)>)?\s*\(\s*(?<url>[^,\r\n\)]+)')) {
            $urlExpression = $match.Groups['url'].Value.Trim()
            $literalUrlMatch = [regex]::Match($urlExpression, "^['`"](?<value>[^'`"]+)['`"]$")
            $resolvedUrlExpression = if ($literalUrlMatch.Success -and -not [string]::IsNullOrWhiteSpace($baseUrlExpression)) {
                "$baseUrlExpression/$($literalUrlMatch.Groups['value'].Value)"
            } else {
                "$baseUrlExpression/$urlExpression"
            }
            $apiCalls.Add([pscustomobject]@{
                feature = $feature
                method = $match.Groups['method'].Value.ToUpperInvariant()
                responseType = $match.Groups['response'].Value.Trim()
                urlExpression = $urlExpression
                path = $path
                line = 1 + [regex]::Matches($content.Substring(0, $match.Index), "`n").Count
                publicMethod = Get-ApiCallOwner $content $match.Index
                transport = 'InheritedApiService'
                baseUrlExpression = $baseUrlExpression
                resolvedUrlExpression = $resolvedUrlExpression
            })
        }
    }
}

$templateFiles = @(
    $sourceInputs | Where-Object { $_ -match '\.html$' } |
        ForEach-Object { [IO.FileInfo]::new((Join-Path $repositoryRoot $_)) } |
        Sort-Object { Get-LlmWikiOrdinalSortKey $_.FullName }
)
$templateContents = @{}
foreach ($file in $templateFiles) {
    $content = [System.IO.File]::ReadAllText($file.FullName)
    $templateContents[$file.FullName] = $content
    $path = ConvertTo-RepositoryPath $file.FullName
    $keys = @(
        [regex]::Matches($content, "['""](?<key>[A-Z][A-Z0-9_.-]+)['""]\s*\|\s*translate") |
            ForEach-Object { $_.Groups['key'].Value } |
            Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique
    )
    if ($keys.Count -gt 0) {
        $translationUsage.Add([pscustomobject]@{
            feature = Get-Feature $path
            path = $path
            keys = $keys
        })
    }
}

$consumerEdges = [System.Collections.Generic.List[object]]::new()
$componentsBySelector = @{}
foreach ($component in $components | Where-Object { -not [string]::IsNullOrWhiteSpace($_.selector) }) {
    $componentsBySelector[$component.selector] = $component
}
$selectorAlternation = @(
    $componentsBySelector.Keys |
        Sort-Object `
            @{ Expression = { $_.Length }; Descending = $true },
            @{ Expression = { Get-LlmWikiOrdinalSortKey $_ } } |
        ForEach-Object { [regex]::Escape($_) }
) -join '|'
# An Angular binding can contain comparisons such as [visible]="count() > 0".
# Only an unquoted '>' ends the opening tag.
$usagePattern = '(?is)<(?<selector>' + $selectorAlternation + ')\b(?<attributes>(?:[^>"'']|"[^"]*"|''[^'']*'')*)>'
foreach ($file in $templateFiles) {
    $content = $templateContents[$file.FullName]
    $usagesBySelector = @(
        [regex]::Matches($content, $usagePattern) |
            Group-Object { $_.Groups['selector'].Value }
    )
    foreach ($usageGroup in $usagesBySelector) {
        $component = $componentsBySelector[$usageGroup.Name]
        $inputsUsed = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        $outputsHandled = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        foreach ($usage in $usageGroup.Group) {
            $attributes = $usage.Groups['attributes'].Value
            foreach ($inputContract in @($component.inputs)) {
                $name = [regex]::Escape($inputContract.name)
                if ($attributes -match "(?i)(?:\[\($name\)\]|\[$name\]|\b$name)\s*=") {
                    $null = $inputsUsed.Add($inputContract.name)
                }
            }
            foreach ($outputContract in @($component.outputs)) {
                $name = [regex]::Escape($outputContract.name)
                $twoWayName = if ($outputContract.name -cmatch 'Change$') { [regex]::Escape(($outputContract.name -creplace 'Change$', '')) } else { $null }
                if ($attributes -match "(?i)\($name\)\s*=" -or ($twoWayName -and $attributes -match "(?i)\[\($twoWayName\)\]\s*=")) {
                    $null = $outputsHandled.Add($outputContract.name)
                }
            }
        }
        $consumerPath = ConvertTo-RepositoryPath $file.FullName
        $consumerEdges.Add([pscustomobject]@{
            component = $component.class
            selector = $component.selector
            componentPath = $component.path
            consumerFeature = Get-Feature $consumerPath
            consumerPath = $consumerPath
            occurrences = $usageGroup.Count
            inputsUsed = @($inputsUsed | Sort-Object { Get-LlmWikiOrdinalSortKey $_ })
            outputsHandled = @($outputsHandled | Sort-Object { Get-LlmWikiOrdinalSortKey $_ })
        })
    }
}

$result = [ordered]@{
    schemaVersion = 1
    summary = [ordered]@{
        components = $components.Count
        componentsWithoutDirectSpecs = @($components | Where-Object { $null -eq $_.specPath }).Count
        inputs = @($components.inputs).Count
        outputs = @($components.outputs).Count
        apiCalls = $apiCalls.Count
        templatesWithTranslations = $translationUsage.Count
        translationKeys = @($translationUsage.keys | Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique).Count
        consumerEdges = $consumerEdges.Count
        consumedComponents = @($consumerEdges.component | Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique).Count
        unconsumedComponents = @(
            $components |
                Where-Object { $_.class -notin @($consumerEdges.component) }
        ).Count
    }
    components = @(
        $components |
            Sort-Object {
                Get-LlmWikiOrdinalSortKey "$($_.feature)`0$($_.class)`0$($_.path)"
            }
    )
    apiCalls = @(
        $apiCalls |
            Sort-Object `
                @{ Expression = { Get-LlmWikiOrdinalSortKey "$($_.feature)`0$($_.path)" } },
                line
    )
    translationUsage = @(
        $translationUsage |
            Sort-Object {
                Get-LlmWikiOrdinalSortKey "$($_.feature)`0$($_.path)"
            }
    )
    consumerEdges = @(
        $consumerEdges |
            Sort-Object {
                Get-LlmWikiOrdinalSortKey "$($_.component)`0$($_.consumerPath)"
            }
    )
}
$jsonText = ($result | ConvertTo-Json -Depth 10).Replace("`r`n", "`n") + "`n"
if ($Check) {
    if (-not (Test-LlmWikiJsonEquivalent -ActualPath $outputPath -ExpectedJson $jsonText -Depth 10)) {
        Write-Host 'Frontend contract index is stale. Run ./.llm-wiki/wiki.ps1 update.'
        exit 1
    }
    Write-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint
    Write-Host "Frontend contract index is current: $($result.summary.components) components, $($result.summary.apiCalls) API calls."
    exit 0
}
Write-LlmWikiTextFileAtomically -Path $outputPath -Content $jsonText
Write-LlmWikiIndexCache $cachePath $outputPath $inputFingerprint
Write-Host "Generated .llm-wiki/generated/frontend-contract-index.json."
