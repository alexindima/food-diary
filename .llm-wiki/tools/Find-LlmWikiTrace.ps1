[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Query,
    [ValidateSet('Text', 'Json')]
    [string]$Format = 'Text',
    [ValidateRange(1, 30)]
    [int]$Limit = 10,
    [switch]$Compact
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path

function ConvertTo-RepositoryPath {
    param([string]$Path)

    $resolvedPath = [System.IO.Path]::GetFullPath($Path)
    $repositoryUri = [System.Uri]::new(($repositoryRoot.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar))
    $pathUri = [System.Uri]::new($resolvedPath)
    return [System.Uri]::UnescapeDataString($repositoryUri.MakeRelativeUri($pathUri).ToString())
}

function Get-LineNumber {
    param([string]$Content, [int]$Index)
    return 1 + ([regex]::Matches($Content.Substring(0, [Math]::Max(0, $Index)), "`n")).Count
}

function Get-SearchTerms {
    param([string]$Text)

    $aliases = @{
        'dietitian' = 'dietologist'; 'nutritionist' = 'dietologist'
        'invitation' = 'invite'; 'inviting' = 'invite'; 'invited' = 'invite'
        'mail' = 'email'
        'url' = 'link'
    }
    # Keep the script Windows PowerShell 5 compatible: non-ASCII aliases are
    # represented as JSON escapes so the file does not depend on a UTF-8 BOM.
    $aliases[(ConvertFrom-Json '"\u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433"')] = 'dietologist'
    $aliases[(ConvertFrom-Json '"\u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433\u0430"')] = 'dietologist'
    $aliases[(ConvertFrom-Json '"\u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433\u0443"')] = 'dietologist'
    $aliases[(ConvertFrom-Json '"\u043f\u0440\u0438\u0433\u043b\u0430\u0441\u0438\u0442\u044c"')] = 'invite'
    $aliases[(ConvertFrom-Json '"\u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435"')] = 'invite'
    $aliases[(ConvertFrom-Json '"\u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u044f"')] = 'invite'
    $aliases[(ConvertFrom-Json '"\u043f\u043e\u0447\u0442\u0430"')] = 'email'
    $aliases[(ConvertFrom-Json '"\u043f\u0438\u0441\u044c\u043c\u043e"')] = 'email'
    $aliases[(ConvertFrom-Json '"\u043f\u0438\u0441\u044c\u043c\u0435"')] = 'email'
    $aliases[(ConvertFrom-Json '"\u0441\u0441\u044b\u043b\u043a\u0430"')] = 'link'
    $aliases[(ConvertFrom-Json '"\u0441\u0441\u044b\u043b\u043a\u0435"')] = 'link'
    $aliases[(ConvertFrom-Json '"\u0441\u0441\u044b\u043b\u043a\u0443"')] = 'link'
    $stopWords = @('a', 'an', 'and', 'for', 'from', 'in', 'of', 'on', 'the', 'to', 'with',
        'bug')

    return @(
        [regex]::Matches($Text.ToLowerInvariant(), '[\p{L}\p{Nd}]+') |
            ForEach-Object {
                $term = $_.Value
                if ($aliases.ContainsKey($term)) { $aliases[$term] } else { $term }
            } |
            Where-Object { $_.Length -ge 3 -and $_ -notin $stopWords } |
            Sort-Object -Unique
    )
}

$querySegments = @($Query -split '[,;\r\n]+' | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Sort-Object -Unique)
if ($querySegments.Count -eq 0) { $querySegments = @($Query.Trim()) }
$queryTerms = @(Get-SearchTerms ($querySegments -join ' '))

$sourceFiles = @(
    # Prune excluded trees before enumeration, preserving the original visible
    # source set (including untracked files) and default no-symlink traversal.
    $directories = [Collections.Generic.Stack[IO.DirectoryInfo]]::new()
    $directories.Push([IO.DirectoryInfo]::new($repositoryRoot))
    $files = while ($directories.Count -gt 0) {
        $directory = $directories.Pop()
        foreach ($child in $directory.EnumerateDirectories()) {
            if ($child.Name -notin @('obj', 'bin', '.artifacts', 'TestResults', 'Migrations') -and
                ($child.Attributes -band ([IO.FileAttributes]::Hidden -bor [IO.FileAttributes]::ReparsePoint)) -eq 0) {
                $directories.Push($child)
            }
        }
        foreach ($file in $directory.EnumerateFiles('*.cs')) {
            if (($file.Attributes -band [IO.FileAttributes]::Hidden) -eq 0 -and $file.Name -notmatch '\.(Designer|g)\.cs$') { $file }
        }
    }
    $files | Sort-Object FullName
)
$sourceDocuments = @(
    foreach ($file in $sourceFiles) {
        $repositoryPath = ConvertTo-RepositoryPath $file.FullName
        [pscustomobject]@{
            file = $file
            content = [System.IO.File]::ReadAllText($file.FullName)
            repositoryPath = $repositoryPath
            isTest = $repositoryPath -match '(^|/)tests/|^Tooling/FoodDiary\.Testing/'
        }
    }
)

$typeContextCache = @{}
function Get-TraceTypeContext([object]$Document) {
    if (-not $typeContextCache.ContainsKey($Document.repositoryPath)) {
        $usingPattern = '(?m)^[ \t]*(?:global[ \t]+)?using[ \t]+(?:(?<alias>[A-Za-z_]\w*)[ \t]*=[ \t]*)?(?:global::)?(?<target>[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)[ \t]*;'
        $namespaces = [regex]::Matches($Document.content, '(?m)^[ \t]*namespace\s+(?<name>[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)')
        $namespace = if ($namespaces.Count -eq 1) { $namespaces[0].Groups['name'].Value } else { '' }
        $aliases = [System.Collections.Generic.Dictionary[string, string]]::new([StringComparer]::Ordinal)
        $imports = [System.Collections.Generic.List[string]]::new()
        if ($namespaces.Count -lt 2) {
            foreach ($declaration in [regex]::Matches($Document.content, $usingPattern)) {
                if ($declaration.Groups['alias'].Success) { $aliases[$declaration.Groups['alias'].Value] = $declaration.Groups['target'].Value }
                else { $imports.Add($declaration.Groups['target'].Value) }
            }
        }
        $typeContextCache[$Document.repositoryPath] = [pscustomobject]@{
            namespace = $namespace
            aliases = $aliases
            imports = @($imports)
            body = [regex]::Replace($Document.content, $usingPattern, '')
        }
    }
    return $typeContextCache[$Document.repositoryPath]
}

$typeDeclarationCache = [System.Collections.Generic.Dictionary[string, object[]]]::new([StringComparer]::Ordinal)
function Get-TraceTypeDeclarations([string]$Name) {
    if (-not $typeDeclarationCache.ContainsKey($Name)) {
        $pattern = '(?m)^[ \t]*(?:[A-Za-z]+[ \t]+)*(?:class|record(?:[ \t]+(?:class|struct))?)[ \t]+' + [regex]::Escape($Name) + '\b'
        $typeDeclarationCache[$Name] = @(foreach ($document in $sourceDocuments) {
            if ($document.isTest) { continue }
            $match = [regex]::Match($document.content, $pattern)
            if (-not $match.Success) { continue }
            $namespace = (Get-TraceTypeContext $document).namespace
            [pscustomobject]@{
                path = $document.repositoryPath
                line = Get-LineNumber $document.content $match.Index
                name = $Name
                namespace = $namespace
                qualifiedName = if ($namespace) { "$namespace.$Name" } else { $Name }
            }
        })
    }
    return $typeDeclarationCache[$Name]
}

function Resolve-TraceTypeName([object]$Context, [string]$Reference, [object[]]$Declarations) {
    if ($Reference.Contains('.')) { return @($Declarations | Where-Object qualifiedName -CEQ $Reference) }
    if ($Context.aliases.ContainsKey($Reference)) {
        return @($Declarations | Where-Object qualifiedName -CEQ $Context.aliases[$Reference])
    }
    $namespace = $Context.namespace
    while ($namespace) {
        $local = @($Declarations | Where-Object namespace -CEQ $namespace)
        if ($local.Count -gt 0) { return $local }
        $separator = $namespace.LastIndexOf('.')
        $namespace = if ($separator -ge 0) { $namespace.Substring(0, $separator) } else { '' }
    }
    return @($Declarations | Where-Object { $_.namespace -ceq '' -or $_.namespace -cin $Context.imports })
}

function Test-TraceTypeReference([object]$Context, [object]$Definition, [object[]]$Declarations) {
    $qualifiedName = [regex]::Escape($Definition.qualifiedName)
    if ($Definition.namespace -and $Context.body -cmatch "(?<![\w.])$qualifiedName\b") { return $true }
    foreach ($alias in $Context.aliases.GetEnumerator()) {
        if ($alias.Value -ceq $Definition.qualifiedName -and $Context.body -cmatch "(?<![\w.])$([regex]::Escape($alias.Key))\b") { return $true }
    }
    if ($Context.body -cnotmatch "(?<![\w.:])$([regex]::Escape($Definition.name))\b") { return $false }
    $resolved = @(Resolve-TraceTypeName $Context $Definition.name $Declarations)
    return $resolved.Count -eq 1 -and $resolved[0].path -ceq $Definition.path
}

# Index declared interface inheritance once; follow one unambiguous same-namespace hop.
$interfaceDeclarations = @(
    foreach ($document in $sourceDocuments) {
        if ($document.isTest) { continue }
        $namespace = [regex]::Match($document.content, '\bnamespace\s+([A-Za-z_][A-Za-z0-9_.]*)').Groups[1].Value
        foreach ($declaration in [regex]::Matches($document.content, '\binterface\s+(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*(?<bases>[^;{]+))?[;{]')) {
            [pscustomobject]@{ name = $declaration.Groups['name'].Value; namespace = $namespace; bases = $declaration.Groups['bases'].Value; path = $document.repositoryPath }
        }
    }
)

$interfaceNameCounts = @{}
foreach ($group in @($interfaceDeclarations | Group-Object name)) { $interfaceNameCounts[$group.Name] = $group.Count }

$implementationDeclarations = @(
    foreach ($document in $sourceDocuments) {
        if ($document.isTest) { continue }
        $pattern = '(?m)^[ \t]*(?<modifiers>(?:[A-Za-z]+[ \t]+)*)(?:class|record(?:[ \t]+class)?)\s+(?<name>[A-Za-z_][A-Za-z0-9_]*)[^;{]*?:\s*(?<bases>[^;{]+?)(?=\s+where\b|[;{])'
        foreach ($declaration in [regex]::Matches($document.content, $pattern)) {
            if ($declaration.Groups['modifiers'].Value -match '\babstract\b') { continue }
            [pscustomobject]@{
                implementation = $declaration.Groups['name'].Value
                bases = $declaration.Groups['bases'].Value
                document = $document
                index = $declaration.Index
            }
        }
    }
)
$implementationCache = @{}
function Resolve-TraceImplementation([string]$Dependency) {
    if ($implementationCache.ContainsKey($Dependency)) { return $implementationCache[$Dependency] }
    $plainDependency = $Dependency -replace '<.*$', ''
    $names = @($plainDependency)
    $definitions = @($interfaceDeclarations | Where-Object name -eq $plainDependency)
    if ($definitions.Count -eq 1) {
        $names += @($interfaceDeclarations | Where-Object {
            $_.namespace -eq $definitions[0].namespace -and $interfaceNameCounts[$_.name] -eq 1 -and
            $_.bases -match "\b$([regex]::Escape($plainDependency))\b"
        } | ForEach-Object name)
    }
    $contractPattern = (@($names | Sort-Object -Unique) | ForEach-Object { [regex]::Escape($_) }) -join '|'
    $resolved = @(
        foreach ($declaration in $implementationDeclarations) {
            $match = [regex]::Match($declaration.bases, "\b(?<via>$contractPattern)\b")
            if ($match.Success) {
                [pscustomobject]@{ contract = $Dependency; viaContract = $match.Groups['via'].Value; evidence = 'source-declaration'; implementation = $declaration.implementation; path = $declaration.document.repositoryPath; line = Get-LineNumber $declaration.document.content $declaration.index }
            }
        }
    )
    $implementationCache[$Dependency] = $resolved
    return $resolved
}

$handlerCandidates = [System.Collections.Generic.List[object]]::new()
foreach ($document in $sourceDocuments) {
    if ($document.isTest) { continue }
    $file = $document.file
    $content = $document.content
    $handlerMatches = [regex]::Matches(
        $content,
        '(?ms)(?:class|sealed\s+class)\s+(?<handler>[A-Za-z_][A-Za-z0-9_]*)\s*(?<ctor>\([^;{]*?\))?\s*:\s*I(?:Command|Query|Request)Handler\s*<\s*(?<request>(?:global::)?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)')
    foreach ($match in $handlerMatches) {
        $requestReference = $match.Groups['request'].Value -creplace '^global::', ''
        $typeContext = Get-TraceTypeContext $document
        $qualifiedRequest = if ($typeContext.aliases.ContainsKey($requestReference)) { $typeContext.aliases[$requestReference] } else { $requestReference }
        $requestName = ($qualifiedRequest -split '\.')[-1]
        $handlerName = $match.Groups['handler'].Value
        $repositoryPath = $document.repositoryPath
        $searchableText = "$requestName $handlerName $repositoryPath $content".ToLowerInvariant()
        $matchedTerms = @($queryTerms | Where-Object { $searchableText.Contains($_) })
        $matchedQueries = @($querySegments | Where-Object {
            $requestName.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
            $handlerName.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0
        })
        $exactNameMatch = @($querySegments | Where-Object { $_ -in @($requestName, $handlerName, $qualifiedRequest) }).Count -gt 0
        if ($matchedQueries.Count -eq 0 -and -not $exactNameMatch -and $matchedTerms.Count -eq 0) { continue }
        $score = ($matchedTerms.Count * 10)
        if ($exactNameMatch) { $score += 100 } elseif ($matchedQueries.Count -gt 0) { $score += 25 }
        foreach ($term in $matchedTerms) {
            if ($requestName.ToLowerInvariant().Contains($term)) { $score += 8 }
            if ($handlerName.ToLowerInvariant().Contains($term)) { $score += 6 }
            if ($repositoryPath.ToLowerInvariant().Contains($term)) { $score += 3 }
        }

        $dependencies = [System.Collections.Generic.List[string]]::new()
        $constructorText = $match.Groups['ctor'].Value
        foreach ($dependencyMatch in [regex]::Matches(
            $constructorText,
            '(?m)(?<type>[A-Z][A-Za-z0-9_]*(?:<[^>]+>)?)\s+[A-Za-z_][A-Za-z0-9_]*')) {
            $dependencyType = $dependencyMatch.Groups['type'].Value
            if ($dependencyType -notin @('IRequest', 'ICommand', 'IQuery', 'CancellationToken')) {
                $dependencies.Add($dependencyType)
            }
        }

        $handlerCandidates.Add([pscustomobject]@{
            request = $requestName
            handler = $handlerName
            path = $repositoryPath
            line = Get-LineNumber $content $match.Index
            dependencies = @($dependencies | Sort-Object -Unique)
            requestReference = $requestReference
            typeContext = $typeContext
            exactNameMatch = $exactNameMatch
            score = $score
            matchedTerms = $matchedTerms
            matchedQueries = $matchedQueries
        })
    }
}

$results = [System.Collections.Generic.List[object]]::new()
foreach ($candidate in ($handlerCandidates | Sort-Object @{ Expression = 'exactNameMatch'; Descending = $true }, @{ Expression = 'score'; Descending = $true }, request, path | Select-Object -First $Limit)) {
    $requestPattern = "\b$([regex]::Escape($candidate.request))\b"
    $handlerPattern = "\b$([regex]::Escape($candidate.handler))\b"
    $requestDeclarations = @(Get-TraceTypeDeclarations $candidate.request)
    $resolvedRequests = @(Resolve-TraceTypeName $candidate.typeContext $candidate.requestReference $requestDeclarations)
    $hasQualifiedReference = $candidate.requestReference.Contains('.') -or $candidate.typeContext.aliases.ContainsKey($candidate.requestReference)
    if ($resolvedRequests.Count -eq 0 -and $requestDeclarations.Count -eq 1 -and -not $hasQualifiedReference) { $resolvedRequests = $requestDeclarations }
    $requestDefinition = if ($resolvedRequests.Count -eq 1) { $resolvedRequests[0] } else { $null }
    $requestResolution = if ($null -ne $requestDefinition) { 'resolved' } elseif ($requestDeclarations.Count -gt 1) { 'ambiguous' } else { 'missing' }
    $requiresScopedReferences = $requestDeclarations.Count -gt 1 -or $hasQualifiedReference
    $handlerDeclarations = if ($requiresScopedReferences) { @(Get-TraceTypeDeclarations $candidate.handler) } else { @() }
    $handlerDefinition = $handlerDeclarations | Where-Object path -CEQ $candidate.path | Select-Object -First 1
    $implementations = [System.Collections.Generic.List[object]]::new()
    $presentation = [System.Collections.Generic.List[object]]::new()
    $tests = [System.Collections.Generic.List[object]]::new()
    $directConsumers = [System.Collections.Generic.List[object]]::new()

    foreach ($dependency in $candidate.dependencies) {
        foreach ($implementation in @(Resolve-TraceImplementation $dependency)) { $implementations.Add($implementation) }
    }

    foreach ($document in $sourceDocuments) {
        $file = $document.file
        $content = $document.content
        $repositoryPath = $document.repositoryPath

        $referencesRequest = $content -match $requestPattern
        $referencesHandler = $content -match $handlerPattern
        if ($requiresScopedReferences -and ($referencesRequest -or $referencesHandler)) {
            $documentContext = Get-TraceTypeContext $document
            $referencesRequest = $null -ne $requestDefinition -and (Test-TraceTypeReference $documentContext $requestDefinition $requestDeclarations)
            $referencesHandler = $null -ne $requestDefinition -and $null -ne $handlerDefinition -and
                (Test-TraceTypeReference $documentContext $handlerDefinition $handlerDeclarations)
        }

        if ($requestResolution -ne 'ambiguous' -and $repositoryPath -match '^(?:FoodDiary\.Presentation\.Api/|Modules/[^/]+/Presentation/)' -and
            ($referencesRequest -or (-not $requiresScopedReferences -and
             ($repositoryPath -match '/Features/' -and
               $repositoryPath -match "/$([regex]::Escape(($candidate.request -replace '(Command|Query|Request)$', '')))[^/]*")))) {
            $presentation.Add([pscustomobject]@{
                path = $repositoryPath
                confidence = if ($referencesRequest) { 'direct' } else { 'heuristic' }
            })
        }

        if ($document.isTest -and
            ($referencesRequest -or $referencesHandler)) {
            $tests.Add([pscustomobject]@{ path = $repositoryPath })
        }
        if (-not $document.isTest -and $repositoryPath -ne $candidate.path -and
            ($referencesRequest -or $referencesHandler)) {
            $directConsumers.Add([pscustomobject]@{
                path = $repositoryPath
                symbols = @(
                    $(if ($referencesRequest) { $candidate.request })
                    $(if ($referencesHandler) { $candidate.handler })
                )
            })
        }
    }

    # Follow an HTTP request type from a command mapping to its controller.
    # Restrict the second hop to the same presentation feature and exact type.
    foreach ($mapping in @($presentation | Where-Object { $_.confidence -eq 'direct' -and $_.path -match '/Mappings/' })) {
        $mappingDocument = $sourceDocuments | Where-Object repositoryPath -eq $mapping.path | Select-Object -First 1
        $featureRoot = $mapping.path -replace '/Mappings/.*$', '/'
        $mappingClass = [regex]::Match($mappingDocument.content, '\bstatic\s+class\s+(?<name>[A-Za-z_][A-Za-z0-9_]*)').Groups['name'].Value
        $mappingMethods = @([regex]::Matches($mappingDocument.content, "\bpublic\s+static\s+$([regex]::Escape($candidate.request))\s+(?<method>[A-Za-z_][A-Za-z0-9_]*)\s*\(") | ForEach-Object { $_.Groups['method'].Value } | Sort-Object -Unique)
        $httpTypes = @([regex]::Matches($mappingDocument.content, '(?s)extension\((?<type>[A-Z][A-Za-z0-9_]*Http(?:Request|Query))\s+\w+\)\s*\{(?<body>.*?)\}') | Where-Object { $_.Groups['body'].Value -match $requestPattern } | ForEach-Object { $_.Groups['type'].Value } | Sort-Object -Unique)
        foreach ($document in $sourceDocuments) {
            if (-not $document.repositoryPath.StartsWith($featureRoot, [StringComparison]::Ordinal) -or $document.repositoryPath -notmatch 'Controller\.cs$') { continue }
            foreach ($mappingMethod in $mappingMethods) {
                if ($mappingClass -and $document.content -match "\b$([regex]::Escape($mappingClass))\s*\.\s*$([regex]::Escape($mappingMethod))\s*\(") {
                    $presentation.Add([pscustomobject]@{ path = $document.repositoryPath; confidence = 'mapping-method'; via = $mapping.path; method = "$mappingClass.$mappingMethod" })
                }
            }
            foreach ($httpType in $httpTypes) {
                if ($document.content -match "\b$([regex]::Escape($httpType))\b") {
                    $presentation.Add([pscustomobject]@{ path = $document.repositoryPath; confidence = 'mapping-type'; via = $mapping.path; requestType = $httpType })
                }
            }
        }
    }
    # Expand only primary-constructor dependencies of direct implementations.
    # Never enqueue these children again: cycles and deep graphs remain bounded.
    $nestedDependencies = [System.Collections.Generic.List[object]]::new()
    $nestedTruncated = $false
    $directImplementations = @($implementations | Sort-Object path, implementation -Unique)
    if ($directImplementations.Count -gt 12) { $nestedTruncated = $true }
    foreach ($parent in @($directImplementations | Select-Object -First 12)) {
        if ($nestedDependencies.Count -ge 24) { $nestedTruncated = $true; break }
        $parentDocument = $sourceDocuments | Where-Object repositoryPath -eq $parent.path | Select-Object -First 1
        $constructor = [regex]::Match($parentDocument.content, "\b(?:class|record)\s+$([regex]::Escape($parent.implementation))\s*\((?<parameters>[^;{]*?)\)\s*:")
        if (-not $constructor.Success) {
            $nestedDependencies.Add([pscustomobject]@{ parentPath = $parent.path; parentSymbol = $parent.implementation; status = 'constructor-not-resolved'; contract = $null; implementations = @(); truncated = $false })
            continue
        }
        $contracts = @([regex]::Matches($constructor.Groups['parameters'].Value, '(?<type>[A-Z][A-Za-z0-9_]*(?:<[^>]+>)?)\s+[A-Za-z_][A-Za-z0-9_]*') | ForEach-Object { $_.Groups['type'].Value } | Sort-Object -Unique)
        foreach ($contract in $contracts) {
            if ($nestedDependencies.Count -ge 24) { $nestedTruncated = $true; break }
            $targets = @(Resolve-TraceImplementation $contract)
            $nestedDependencies.Add([pscustomobject]@{
                parentPath = $parent.path; parentSymbol = $parent.implementation; contract = $contract
                status = if ($targets.Count -eq 0) { 'implementation-not-resolved' } elseif ($targets.Count -gt 1) { 'multiple-source-candidates' } else { 'source-candidate' }
                implementations = @($targets | Select-Object -First 4); truncated = $targets.Count -gt 4
            })
        }
        if ($nestedTruncated -and $nestedDependencies.Count -ge 24) { break }
    }
    $filteredDirectConsumers = @($directConsumers | Where-Object {
        $null -eq $requestDefinition -or $_.path -ne $requestDefinition.path
    } | Group-Object path | ForEach-Object { $_.Group | Select-Object -First 1 } | Sort-Object path)
    $impactPaths = @(
        @(if ($null -ne $requestDefinition) { $requestDefinition.path }) + @($candidate.path) +
        @($implementations | ForEach-Object path) +
        @($presentation | ForEach-Object path) +
        @($filteredDirectConsumers | ForEach-Object path) +
        @($tests | ForEach-Object path) |
            Where-Object { $_ } | Sort-Object -Unique
    )
    $results.Add([pscustomobject]@{
        request = $candidate.request
        match = [pscustomobject]@{
            score = $candidate.score
            queryTerms = $queryTerms
            matchedTerms = $candidate.matchedTerms
            matchedQueries = $candidate.matchedQueries
        }
        requestDefinition = $requestDefinition
        requestResolution = $requestResolution
        requestDefinitionCandidates = @(if ($requestResolution -eq 'ambiguous') { $requestDeclarations })
        handler = [pscustomobject]@{
            name = $candidate.handler
            path = $candidate.path
            line = $candidate.line
        }
        traceDepth = 'handler-plus-one-service-hop'
        limitations = @(
            'Source navigation only; constructor dependencies are not runtime call or DI proof. Only one primary-constructor service hop is expanded; deeper dependencies, conventional constructors, and runtime DI require inspection.'
            if ($requestResolution -eq 'ambiguous') { 'The request type is ambiguous in this handler context. Same-named declarations are listed without attributing request consumers or tests.' }
        )
        nestedDependencies = @($nestedDependencies)
        nestedDependenciesTruncated = $nestedTruncated
        unresolvedDependencies = @($candidate.dependencies | Where-Object { $_ -notin @($implementations | ForEach-Object contract) })
        dependencies = $candidate.dependencies
        implementations = @($implementations | Sort-Object contract, implementation, path -Unique)
        presentation = @($presentation | Sort-Object path -Unique)
        tests = @($tests | Sort-Object path -Unique)
        directConsumers = $filteredDirectConsumers
        impact = [pscustomobject]@{
            paths = $impactPaths
            symbols = @(@($candidate.request, $candidate.handler) + @($implementations | ForEach-Object implementation) | Where-Object { $_ } | Sort-Object -Unique)
            consumers = @(@($filteredDirectConsumers | ForEach-Object path) + @($presentation | ForEach-Object path) + @($tests | ForEach-Object path) | Where-Object { $_ } | Sort-Object -Unique)
        }
    })
}

if ($Format -eq 'Json') {
    @($results) | ConvertTo-Json -Depth 8
    exit 0
}

if ($results.Count -eq 0) {
    Write-Host "No request handlers matched '$Query'."
    exit 0
}

$displayResults = if ($Compact) { @($results | Select-Object -First 1) } else { @($results) }
foreach ($result in $displayResults) {
    Write-Host "$($result.request) -> $($result.handler.name)"
    if ($result.PSObject.Properties['requestDefinition'] -and $null -ne $result.requestDefinition) {
        Write-Host "  Request: $($result.requestDefinition.path):$($result.requestDefinition.line)"
    } elseif ($result.requestResolution -eq 'ambiguous') {
        Write-Host '  Request definition is ambiguous. Use -Format Json for the declaration candidates.'
    }
    Write-Host "  Handler: $($result.handler.path):$($result.handler.line)"
    if ($result.dependencies.Count -gt 0) {
        Write-Host "  Dependencies: $($result.dependencies -join ', ')"
    }
    foreach ($implementation in @($result.implementations | Select-Object -First $(if ($Compact) { 5 } else { 1000 }))) {
        Write-Host "  Implementation: $($implementation.contract) -> $($implementation.implementation) ($($implementation.path):$($implementation.line))"
    }
    foreach ($entry in @($result.presentation | Select-Object -First $(if ($Compact) { 5 } else { 1000 }))) {
        Write-Host "  Presentation [$($entry.confidence)]: $($entry.path)"
    }
    foreach ($test in @($result.tests | Select-Object -First $(if ($Compact) { 5 } else { 1000 }))) {
        Write-Host "  Test: $($test.path)"
    }
    if ($Compact) { Write-Host '  Compact trace: use -FullTrace for every match and consumer.' }
    Write-Host ''
}
