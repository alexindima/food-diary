[CmdletBinding()]
param(
    [switch]$Check,
    [switch]$ReuseUnchangedCheck
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiIndexCache.ps1')
$wikiRoot = Split-Path -Parent $PSScriptRoot
# Git hooks can inherit a relative GIT_WORK_TREE that changes meaning under -C.
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $wikiRoot '..'))
$catalogPath = Join-Path $wikiRoot 'generated/repository-catalog.json'
$boundaryManifestPath = Join-Path $repositoryRoot 'docs/architecture/backend-modules.json'
$outputRoot = Join-Path $wikiRoot 'generated/modules'
$generatorPath = '.llm-wiki/tools/Build-LlmWikiModulePages.ps1'
$cachePath = Join-Path $repositoryRoot '.artifacts/llm-wiki/index-cache/module-pages.json'

if (-not (Test-Path -LiteralPath $catalogPath)) {
    throw 'Repository catalog is missing. Run Build-LlmWikiCatalog.ps1 first.'
}
if (-not (Test-Path -LiteralPath $boundaryManifestPath)) {
    throw 'Backend module boundary manifest is missing: docs/architecture/backend-modules.json.'
}

function ConvertTo-RepositoryPath {
    param([string]$Path)

    $resolvedPath = [System.IO.Path]::GetFullPath($Path)
    $repositoryUri = [System.Uri]::new(($repositoryRoot.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar))
    $pathUri = [System.Uri]::new($resolvedPath)
    return [System.Uri]::UnescapeDataString($repositoryUri.MakeRelativeUri($pathUri).ToString())
}

function ConvertTo-Slug {
    param([string]$Name)

    $slug = [regex]::Replace($Name, '([a-z0-9])([A-Z])', '$1-$2')
    return $slug.ToLowerInvariant()
}

function Get-RepositoryFilePaths {
    $paths = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard') -FailureMessage 'Unable to enumerate repository files.')
    return @($paths | Where-Object { $_ } | Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique)
}

function Get-ModulePageCacheState([string[]]$Paths) {
    if (-not $Paths) { $Paths = @(Get-RepositoryFilePaths) }
    # Path presence affects source-area discovery even for non-C# files. Own
    # Markdown outputs are checked separately, and artifact files are not sources.
    $inventory = @($Paths | Where-Object { $_ -notmatch '^\.llm-wiki/generated/modules/|^\.artifacts/' })
    $inputs = @($Paths | Where-Object { $_ -match '\.cs$' }) + @(
        $generatorPath, '.llm-wiki/tools/Get-LlmWikiContractConsumers.ps1',
        '.llm-wiki/tools/LlmWikiGitPaths.ps1', '.llm-wiki/tools/LlmWikiJson.ps1',
        '.llm-wiki/tools/LlmWikiIndexCache.ps1', '.llm-wiki/generated/repository-catalog.json',
        '.llm-wiki/tools/LlmWikiSourceMatching.cs', '.llm-wiki/tools/LlmWikiNativeCompilation.ps1',
        '.llm-wiki/tools/LlmWikiQueryCache.ps1', '.llm-wiki/tools/LlmWikiChangeSetSnapshot.ps1',
        'docs/architecture/backend-modules.json', 'docs/architecture/module-dependencies.json'
    )
    # Resolve-AbstractionAreaPath also observes these physical directories.
    $directoryFacts = @(
        foreach ($module in $allModules) {
            $areaProperty = $module.boundary.sourceMappings.PSObject.Properties['abstractionAreas']
            $areas = if ($null -ne $areaProperty) { @($areaProperty.Value) } else { @($module.name) }
            if (-not $areas) { $areas = @($module.name) }
            foreach ($area in $areas) {
                $root = (([string]$area).Replace('\', '/') -replace '^\./', '').Split('/')[0]
                foreach ($directory in @($root, "Modules/$root/Application.Abstractions")) {
                    "$directory`:$([IO.Directory]::Exists((Join-Path $repositoryRoot $directory)))"
                }
            }
        }
    )
    $outputs = @(Get-ChildItem -LiteralPath $outputRoot -Filter '*.md' -File -ErrorAction SilentlyContinue | ForEach-Object { ConvertTo-RepositoryPath $_.FullName })
    return [pscustomobject]@{
        inputFingerprint = Get-LlmWikiIndexEntryFingerprint @(
            'module-pages-cache=1',
            ('inventory:' + (Get-LlmWikiIndexEntryFingerprint $inventory)),
            ('contents:' + (Get-LlmWikiIndexInputFingerprint $repositoryRoot $inputs)),
            ('directories:' + (Get-LlmWikiIndexEntryFingerprint $directoryFacts))
        )
        outputFingerprint = Get-LlmWikiIndexOutputSetFingerprint $repositoryRoot $outputs
    }
}

function Save-ModulePageCache {
    $current = Get-ModulePageCacheState
    if ($current.inputFingerprint -cne $cacheState.inputFingerprint) {
        throw 'Module-page inputs changed during generation; no cache receipt was published.'
    }
    Write-LlmWikiIndexSetCache $cachePath $current.inputFingerprint $current.outputFingerprint
}

function New-FrontMatter {
    param(
        [string]$Id,
        [string[]]$Sources
    )

    $lines = [System.Collections.Generic.List[string]]::new()
    $lines.Add('---')
    $lines.Add("id: $Id")
    $lines.Add('kind: module')
    $lines.Add('status: current')
    $lines.Add("generated_by: $generatorPath")
    $lines.Add('sources:')
    foreach ($source in $Sources) {
        $lines.Add("  - $source")
    }
    $lines.Add('---')
    return ,$lines
}

$catalog = Get-Content -LiteralPath $catalogPath -Raw | ConvertFrom-Json
$boundaryManifest = Get-Content -LiteralPath $boundaryManifestPath -Raw | ConvertFrom-Json
$moduleGraph = Get-Content -LiteralPath (Join-Path $repositoryRoot 'docs/architecture/module-dependencies.json') -Raw | ConvertFrom-Json
$allModules = [System.Collections.Generic.List[object]]::new()
foreach ($graphModule in $catalog.applicationModules) {
    $allModules.Add([pscustomobject]@{
        name = $graphModule.name
        dependencies = @($graphModule.dependencies)
        origin = 'module-graph'
        project = $null
        boundary = $boundaryManifest.modules.($graphModule.name)
    })
}
foreach ($extractedModule in $catalog.extractedApplicationModules) {
    if (@($allModules | Where-Object { $_.name -eq $extractedModule.name }).Count -eq 0) {
        $graphEntry = $moduleGraph.modules.PSObject.Properties[$extractedModule.name]
        if ($null -eq $graphEntry) { throw "Extracted module '$($extractedModule.name)' has no declared module dependency graph entry." }
        $allModules.Add([pscustomobject]@{
            name = $extractedModule.name
            dependencies = @($graphEntry.Value)
            origin = 'extracted-project'
            project = $extractedModule.project
            boundary = $boundaryManifest.modules.($extractedModule.name)
        })
    }
}
$moduleNames = @($allModules | ForEach-Object { $_.name })
if ($moduleNames.Count -ne [int]$boundaryManifest.inventory.totalModules) {
    throw "Backend module inventory mismatch: catalog=$($moduleNames.Count), manifest=$($boundaryManifest.inventory.totalModules)."
}
$missingBoundaryModules = @($moduleNames | Where-Object { $null -eq $boundaryManifest.modules.$_ })
if ($missingBoundaryModules.Count -gt 0) {
    throw "Backend module boundary metadata is missing for: $($missingBoundaryModules -join ', ')."
}
$repositoryFilePaths = @(Get-RepositoryFilePaths)
$cacheState = Get-ModulePageCacheState $repositoryFilePaths
if ($ReuseUnchangedCheck -and (Test-LlmWikiIndexSetCache $cachePath $cacheState.inputFingerprint $cacheState.outputFingerprint)) {
    Write-Host "Generated application-module pages cache hit: $($moduleNames.Count) modules; inputs, inventory, generator and every output are unchanged."
    return
}
$repositoryAreas = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
. (Join-Path $PSScriptRoot 'LlmWikiNativeCompilation.ps1')
$sourceMatchingType = Get-LlmWikiCompiledToolType -RepositoryRoot $repositoryRoot -SourceFile 'LlmWikiSourceMatching.cs' -ClassName SourceMatching
$allSourceText = if ($null -ne $sourceMatchingType) {
    $sourceMatchingType::ReadSources($repositoryRoot, [string[]]@($repositoryFilePaths | Where-Object { $_ -match '\.cs$' }))
} else { $null }
foreach ($repositoryFile in $repositoryFilePaths) {
    $area = [string]$repositoryFile
    while ($area.Contains('/')) {
        $area = $area.Substring(0, $area.LastIndexOf('/'))
        [void]$repositoryAreas.Add($area)
    }
}
$sourceFiles = @(
    $repositoryFilePaths |
        Where-Object {
            $_ -match '\.cs$' -and
            $_ -match '^(?:Modules/|FoodDiary\.Application(?:\.|/)|FoodDiary\.Presentation\.Api/|FoodDiary\.JobManager/|FoodDiary\.Initializer/|FoodDiary\.Web\.Api/|FoodDiary\.Integrations/)' -and
            "/$_/" -notmatch '/(node_modules|obj|bin|dist[^/]*|coverage|\.artifacts|TestResults)/'
        } |
        Where-Object { Test-Path -LiteralPath (Join-Path $repositoryRoot $_) } |
        ForEach-Object {
            $repositoryPath = $_.Replace('\', '/')
            [pscustomobject]@{
                path = $repositoryPath
                content = $(if ($null -ne $allSourceText) { $allSourceText[$repositoryPath] } else { [IO.File]::ReadAllText((Join-Path $repositoryRoot $repositoryPath)) })
            }
        }
)
$allTestFiles = @(
    $repositoryFilePaths |
        Where-Object {
            "/$_" -match '/tests/' -and
            $_ -match '\.cs$' -and
            "/$_/" -notmatch '/(obj|bin|\.artifacts|TestResults)/'
        } |
        Where-Object { Test-Path -LiteralPath (Join-Path $repositoryRoot $_) } |
        Where-Object {
            $text = if ($null -ne $allSourceText) { $allSourceText[$_] } else { [IO.File]::ReadAllText((Join-Path $repositoryRoot $_)) }
            $text -cmatch '\[\s*(?:\w+\.)*(?:\w*Fact|\w*Theory|Test|TestCase|TestMethod)(?:Attribute)?\b'
        }
)
$sourceFilesByArea = @{}
$sourceFilePaths = [string[]]@($sourceFiles | ForEach-Object path)

function Get-SourceFilesUnder {
    param([string]$Area)

    $normalizedArea = $Area.TrimEnd('/', '\').Replace('\', '/')
    if ($sourceFilesByArea.ContainsKey($normalizedArea)) {
        return @($sourceFilesByArea[$normalizedArea])
    }

    $prefix = $normalizedArea + '/'
    $matches = [Collections.Generic.List[object]]::new()
    if ($null -ne $sourceMatchingType) {
        foreach ($index in $sourceMatchingType::FindPrefix($sourceFilePaths, $prefix)) { $matches.Add($sourceFiles[$index]) }
    } else {
        foreach ($sourceFile in $sourceFiles) {
            if ($sourceFile.path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { $matches.Add($sourceFile) }
        }
    }
    $sourceFilesByArea[$normalizedArea] = $matches
    return @($matches)
}

$hostSourceAreas = @{}
foreach ($hostArea in @('FoodDiary.Presentation.Api', 'FoodDiary.JobManager', 'FoodDiary.Initializer', 'FoodDiary.Web.Api', 'FoodDiary.Integrations')) {
    $referencedAreas = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($file in @(Get-SourceFilesUnder $hostArea)) {
        foreach ($match in [regex]::Matches($file.content, 'FoodDiary\.Application(?:\.Abstractions)?\.(?<area>[A-Za-z0-9_]+)(?:\.|;)', [Text.RegularExpressions.RegexOptions]::IgnoreCase)) {
            [void]$referencedAreas.Add($match.Groups['area'].Value)
        }
        foreach ($match in [regex]::Matches($file.content, 'FoodDiary\.Modules\.(?<area>[A-Za-z0-9_]+)(?:\.|;)', [Text.RegularExpressions.RegexOptions]::IgnoreCase)) {
            [void]$referencedAreas.Add($match.Groups['area'].Value)
        }
    }
    $hostSourceAreas[$hostArea] = $referencedAreas
}

function Get-BoundaryMappingValues {
    param([object]$Boundary, [string]$Name, [string[]]$Default)

    $property = $Boundary.sourceMappings.PSObject.Properties[$Name]
    if ($null -ne $property -and @($property.Value).Count -gt 0) {
        return @($property.Value)
    }
    return @($Default)
}

function Get-SourceAreaPaths {
    param([string]$ModuleName, [object]$Boundary)

    $candidatePaths = [Collections.Generic.List[string]]::new()
    foreach ($logicalRoot in @(Get-BoundaryMappingValues $Boundary 'logicalRoot' @("Modules/$ModuleName"))) {
        $candidatePaths.Add("$([string]$logicalRoot)/Presentation")
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'applicationProjects' @("FoodDiary.Application/$ModuleName"))) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'applicationAbstractionProjects' @())) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'contractProjects' @())) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'domainProjects' @())) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'infrastructureProjects' @())) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($projectName in @(Get-BoundaryMappingValues $Boundary 'persistenceModelProjects' @())) {
        $candidatePaths.Add([string]$projectName)
    }
    foreach ($area in @(Get-BoundaryMappingValues $Boundary 'abstractionAreas' @($ModuleName))) {
        $candidatePaths.Add((Resolve-AbstractionAreaPath ([string]$area)))
    }
    foreach ($area in @(Get-BoundaryMappingValues $Boundary 'domainAreas' @($ModuleName))) {
        $candidatePaths.Add("FoodDiary.Domain/Entities/$area")
    }
    foreach ($area in @(Get-BoundaryMappingValues $Boundary 'persistenceAreas' @($ModuleName))) {
        $candidatePaths.Add("FoodDiary.Infrastructure/Persistence/$area")
        $candidatePaths.Add("FoodDiary.Infrastructure/Persistence/Configurations/$area")
    }
    foreach ($area in @(Get-BoundaryMappingValues $Boundary 'adapterAreas' @())) {
        $candidatePaths.Add([string]$area)
    }
    # Keep the legacy fallback while modules are migrated incrementally.
    $candidatePaths.Add("FoodDiary.Presentation.Api/Features/$ModuleName")

    return @($candidatePaths | Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique | Where-Object {
        # Empty legacy folders and ignored build outputs are absent in a clean checkout.
        # Derive source areas from repository files, not workstation directory residue.
        $repositoryAreas.Contains($_.TrimEnd('/'))
    })
}

function Resolve-AbstractionAreaPath {
    param([string]$Area)

    $normalizedArea = ($Area.Replace('\', '/') -replace '^\./', '').TrimEnd('/')
    $rootDirectory = ($normalizedArea -split '/', 2)[0]
    if (Test-Path -LiteralPath (Join-Path $repositoryRoot $rootDirectory) -PathType Container) {
        return $normalizedArea
    }
    $moduleAbstractions = "Modules/$rootDirectory/Application.Abstractions"
    if (Test-Path -LiteralPath (Join-Path $repositoryRoot $moduleAbstractions) -PathType Container) {
        return $moduleAbstractions
    }
    return $normalizedArea
}

function Get-ContractImports {
    param([string[]]$SourceAreas, [string]$OwningModule)

    # Keep one deterministic file/line witness per imported surface. These are
    # source imports, separate from the declared business graph and runtime DI.
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $pattern = '(?m)^[ \t]*(?:global\s+)?using\s+(?:static\s+|\w+\s*=\s*)?(?:global::)?FoodDiary\.(?:Modules\.(?<area>\w+)\.(?<surface>Contracts|Service\.Contracts|Domain\.Contracts|Application\.Abstractions)|(?<surface>Application\.Abstractions)\.(?<area>\w+))\b'
    foreach ($sourceArea in $SourceAreas) {
        foreach ($file in @(Get-SourceFilesUnder $sourceArea)) {
            foreach ($match in [regex]::Matches($file.content, $pattern)) {
                $area = $match.Groups['area'].Value
                $surface = $match.Groups['surface'].Value
                if ($area -in @('Common', $OwningModule) -or -not $seen.Add("$area.$surface")) { continue }
                [pscustomobject]@{
                    consumer = $OwningModule
                    owner = $area
                    surface = "$area.$surface"
                    path = $file.path
                    line = 1 + [regex]::Matches($file.content.Substring(0, $match.Index), "`n").Count
                }
            }
        }
    }
}

function Get-TestLayer([string]$Path) {
    if ($Path -match 'ArchitectureTests') { return 'architecture-boundary' }
    if ($Path -match 'IntegrationTests') { return 'integration' }
    if ($Path -match '[./](Presentation|Domain|Infrastructure|Application)[./]') { return $Matches[1].ToLowerInvariant() }
    return 'other'
}

function Get-HostConsumers {
    param([string]$ModuleName, [string[]]$ContractAreas, [string]$ExtractedProject)

    $consumers = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    if (-not [string]::IsNullOrWhiteSpace($ExtractedProject)) {
        foreach ($project in @($catalog.dotnet.projects)) {
            $isInternalModuleProject = ([string]$project.name).StartsWith(
                "FoodDiary.Modules.$ModuleName.",
                [StringComparison]::Ordinal)
            if (-not [bool]$project.isTestProject -and
                -not $isInternalModuleProject -and
                @($project.projectReferences) -contains $ExtractedProject) {
                [void]$consumers.Add([string]$project.name)
            }
        }
    }
    $searchAreas = @($ModuleName) + @($ContractAreas)
    foreach ($hostArea in @('FoodDiary.Presentation.Api', 'FoodDiary.JobManager', 'FoodDiary.Initializer', 'FoodDiary.Web.Api', 'FoodDiary.Integrations')) {
        if (@($searchAreas | Where-Object { $hostSourceAreas[$hostArea].Contains([string]$_) }).Count -gt 0) {
            [void]$consumers.Add($hostArea)
        }
    }
    return @($consumers | Sort-Object { Get-LlmWikiOrdinalSortKey $_ })
}

$sourceAreasByModule = @{}
$contractImports = @(
    foreach ($module in $allModules) {
        $areas = @(Get-SourceAreaPaths $module.name $module.boundary)
        $sourceAreasByModule[$module.name] = $areas
        $applicationAreas = @($areas | Where-Object { $_ -match '^(?:FoodDiary\.Application(?:\.|/)|Modules/[^/]+/Application(?:/|$))' })
        Get-ContractImports $applicationAreas $module.name
    }
)

# Resolve imported entity names from source. A using directive alone says
# nothing about which of several public declarations actually exposes a type.
$publicTypePattern = '\bpublic\s+(?:(?:sealed|abstract|closed|partial|readonly|static)\s+)*(?<kind>interface|record(?:\s+(?:class|struct))?|class|struct|enum|union)\s+(?<name>[A-Za-z_]\w*)'
$entitiesByNamespace = @{}
foreach ($file in $sourceFiles) {
    if ($file.path -notmatch '/Domain/Entities/') { continue }
    $namespace = [regex]::Match($file.content, '(?m)^\s*namespace\s+(FoodDiary\.Modules\.\w+\.Domain\.Entities(?:\.\w+)*)\b').Groups[1].Value
    if (-not $namespace) { continue }
    if (-not $entitiesByNamespace.ContainsKey($namespace)) {
        $entitiesByNamespace[$namespace] = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    }
    foreach ($type in [regex]::Matches($file.content, $publicTypePattern)) {
        [void]$entitiesByNamespace[$namespace].Add($type.Groups['name'].Value)
    }
}

$generatedFiles = [ordered]@{}
$usersContextReadiness = & (Join-Path $PSScriptRoot 'Get-LlmWikiContractConsumers.ps1') -Contract IUserContextService -SourceTextByPath $allSourceText -Format Json | ConvertFrom-Json
$usersProfileReadiness = & (Join-Path $PSScriptRoot 'Get-LlmWikiContractConsumers.ps1') -Contract IUserProfileReadService -SourceTextByPath $allSourceText -Format Json | ConvertFrom-Json
$indexLines = New-FrontMatter 'generated.application-modules' @(
    $generatorPath
    '.llm-wiki/generated/repository-catalog.json'
    'docs/architecture/module-dependencies.json'
    'docs/architecture/backend-modules.json'
)
$indexLines.Add('')
$indexLines.Add('# Application Modules')
$indexLines.Add('')
$indexLines.Add("This index unifies $([int]$boundaryManifest.inventory.folderModules) folder modules and $([int]$boundaryManifest.inventory.extractedModules) extracted application modules.")
$indexLines.Add('Business-module edges, abstraction contracts, adapter consumers, and runtime composition')
$indexLines.Add('are reported separately; `none observed` never means proven isolation.')
$indexLines.Add('')
$indexLines.Add('| Module | Role | Business deps | Contract deps | App consumers | Host consumers | Enforcement |')
$indexLines.Add('| --- | --- | ---: | ---: | ---: | ---: | --- |')

foreach ($module in @($allModules | Sort-Object { Get-LlmWikiOrdinalSortKey $_.name })) {
    $moduleName = [string]$module.name
    $slug = ConvertTo-Slug $moduleName
    $relativeOutputPath = ".llm-wiki/generated/modules/$slug.md"
    $boundary = $module.boundary
    $dependencies = @($module.dependencies | Sort-Object { Get-LlmWikiOrdinalSortKey $_ })
    $consumers = @(
        $allModules |
            Where-Object { @($_.dependencies) -contains $moduleName } |
            ForEach-Object { $_.name } |
            Sort-Object { Get-LlmWikiOrdinalSortKey $_ }
    )
    $presentationPrefixes = @(Get-BoundaryMappingValues $boundary 'logicalRoot' @("Modules/$moduleName") | ForEach-Object {
        ([string]$_).Replace('\', '/').TrimEnd('/') + '/Presentation/'
    })
    $controllers = @(
        $catalog.http.controllers |
            Where-Object {
                $controllerPath = [string]$_.path
                if (@($presentationPrefixes | Where-Object { $controllerPath.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0) {
                    $true
                } elseif ($controllerPath.StartsWith('Modules/', [StringComparison]::OrdinalIgnoreCase)) {
                    $false
                } else {
                    $controllerPath -match "/Features/$([regex]::Escape($moduleName))/" -or
                        $_.name -like "$moduleName*Controller"
                }
            } |
            Sort-Object { Get-LlmWikiOrdinalSortKey $_.path }
    )
    $sourceDirectories = $sourceAreasByModule[$moduleName]
    $outgoing = @($contractImports | Where-Object consumer -eq $moduleName | Sort-Object { Get-LlmWikiOrdinalSortKey $_.surface })
    $incoming = @($contractImports | Where-Object owner -eq $moduleName | Sort-Object { Get-LlmWikiOrdinalSortKey "$($_.consumer).$($_.surface)" })
    $contractAreas = @(Get-BoundaryMappingValues $boundary 'abstractionAreas' @($moduleName))
    $contractProjectAreas = @(Get-BoundaryMappingValues $boundary 'contractProjects' @()) +
        @($sourceDirectories | Where-Object { $_ -match '/Domain\.Contracts$' })
    $contractDependencies = @($outgoing | ForEach-Object owner | Sort-Object { Get-LlmWikiOrdinalSortKey $_ } -Unique)
    $hostConsumers = @(Get-HostConsumers $moduleName $contractAreas ([string]$module.project))
    $publicContractFiles = @(@(
        foreach ($area in $contractAreas) { Get-SourceFilesUnder (Resolve-AbstractionAreaPath $area) }
        foreach ($area in $contractProjectAreas) { Get-SourceFilesUnder $area }
    ) | Where-Object { $_.content -cmatch $publicTypePattern } | Sort-Object { Get-LlmWikiOrdinalSortKey $_.path } -Unique)
    $publicContractTypes = @(
        foreach ($contractFile in $publicContractFiles) {
            $content = [regex]::Replace($contractFile.content, '(?s)/\*.*?\*/|//[^\r\n]*', '')
            $entityNames = @(
                foreach ($import in [regex]::Matches($content, '\busing\s+(?:global::)?(?<ns>FoodDiary\.Modules\.\w+\.Domain\.Entities(?:\.\w+)*)\s*;')) {
                    $entitiesByNamespace[$import.Groups['ns'].Value]
                }
            )
            $declarations = [regex]::Matches($content, $publicTypePattern)
            for ($i = 0; $i -lt $declarations.Count; $i++) {
                $match = $declarations[$i]
                $end = if ($i + 1 -lt $declarations.Count) { $declarations[$i + 1].Index } else { $content.Length }
                $scope = $content.Substring($match.Index + $match.Length, $end - $match.Index - $match.Length)
                $references = @(
                    foreach ($name in $entityNames) {
                        if ($name -and $scope -cmatch "\b$name\b") { $name }
                    }
                    foreach ($entity in [regex]::Matches($scope, '\bFoodDiary\.(?:Modules\.\w+\.)?Domain\.Entities\.[\w.]+')) {
                        $entity.Value
                    }
                )
                [pscustomobject]@{
                    kind = $match.Groups['kind'].Value
                    name = $match.Groups['name'].Value
                    repositoryShaped = $match.Groups['name'].Value -match 'Repository|Store'
                    projectionShaped = $match.Groups['name'].Value -match '(?:Dto|Model|ReadModel|Projection|Response|Request)$'
                    domainEntityReference = $references.Count -gt 0
                    entities = @($references | Sort-Object -Unique)
                    path = $contractFile.path
                }
            }
        }
    )
    # Interleave the available test layers before applying the page budget.
    $layerCounts = @{}
    $modulePattern = "/$([regex]::Escape($moduleName))(/|[^/]*Tests?\.cs$)"
    $matchedTests = @(
        foreach ($path in $allTestFiles) {
            if ($path -match '^Modules/([^/]+)/tests/') {
                if ($Matches[1] -ne $moduleName) { continue }
            } elseif ($path -notmatch $modulePattern) { continue }
            $layer = Get-TestLayer $path
            $layerCounts[$layer]++
            [pscustomobject]@{ path = $path; layer = $layer; rank = $layerCounts[$layer] }
        }
    )
    $tests = @($matchedTests | Sort-Object rank, { Get-LlmWikiOrdinalSortKey $_.path } | Select-Object -First 30)

    $lines = New-FrontMatter "generated.module.$slug" @(
        $generatorPath
        '.llm-wiki/generated/repository-catalog.json'
        'docs/architecture/module-dependencies.json'
        'docs/architecture/backend-modules.json'
    )
    $lines.Add('')
    $lines.Add("# $moduleName")
    $lines.Add('')
    $lines.Add('## Graph')
    $lines.Add('')
    $lines.Add("- Origin: $($module.origin)")
    if (-not [string]::IsNullOrWhiteSpace($module.project)) {
        $lines.Add(('- Extracted project: `{0}`' -f $module.project))
    }
    $lines.Add("- Business-module dependencies: $(if ($dependencies.Count) { $dependencies -join ', ' } else { 'none observed' })")
    $lines.Add("- Abstraction-contract dependencies: $(if ($contractDependencies.Count) { $contractDependencies -join ', ' } else { 'none observed' })")
    $lines.Add("- Business-module consumers: $(if ($consumers.Count) { $consumers -join ', ' } else { 'none observed' })")
    $lines.Add("- Host/adapter consumers: $(if ($hostConsumers.Count) { $hostConsumers -join ', ' } else { 'none observed' })")
    $lines.Add('- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.')
    $lines.Add('')
    if ($outgoing.Count -or $incoming.Count) {
        $lines.Add('## Application Contract Imports')
        $lines.Add('')
        $lines.Add('| Consumer | Contract surface | Example import |')
        $lines.Add('| --- | --- | --- |')
        foreach ($edge in $outgoing + $incoming) {
            $lines.Add(('| {0} | `{1}` | `{2}:{3}` |' -f $edge.consumer, $edge.surface, $edge.path, $edge.line))
        }
        $lines.Add('')
    }
    $lines.Add('## Source Areas')
    $lines.Add('')
    if ($sourceDirectories.Count -eq 0) {
        $lines.Add('- No exact module-named source directory was found.')
    } else {
        foreach ($sourceDirectory in $sourceDirectories) {
            $lines.Add(('- `{0}`' -f $sourceDirectory))
        }
    }
    $lines.Add('')
    $lines.Add('## HTTP Surface')
    $lines.Add('')
    if ($controllers.Count -eq 0) {
        $lines.Add('No literal attribute-routed controller was associated with this module.')
    } else {
        foreach ($controller in $controllers) {
            $lines.Add("### $($controller.name)")
            $lines.Add('')
            $lines.Add(('Source: `{0}`' -f $controller.path))
            $lines.Add('')
            foreach ($endpoint in $controller.endpoints) {
                $lines.Add(('- `{0} {1}`' -f $endpoint.verb, $endpoint.route))
            }
            $lines.Add('')
        }
    }
    $lines.Add('## Boundary Health')
    $lines.Add('')
    $lines.Add("- Role: $($boundary.role)")
    $lines.Add("- Physical isolation: $($boundary.physicalIsolation)")
    $lines.Add("- Architecture guardrails: $($boundary.enforcement)")
    $lines.Add("- Declared owned entities: $(if (@($boundary.ownedEntities).Count) { @($boundary.ownedEntities) -join ', ' } else { 'not yet enumerated' })")
    $lines.Add("- Public contract files: $($publicContractFiles.Count)")
    $lines.Add("- Observed external consumer groups: $($consumers.Count + $hostConsumers.Count)")
    $lines.Add("- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page")
    $lines.Add('')
    $lines.Add('## Public Surface')
    $lines.Add('')
    $lines.Add("- Public contract types: $($publicContractTypes.Count)")
    $lines.Add("- Interfaces: $(@($publicContractTypes | Where-Object kind -eq 'interface').Count)")
    $lines.Add("- DTO/read-model/projection types: $(@($publicContractTypes | Where-Object projectionShaped).Count)")
    $lines.Add("- Enums: $(@($publicContractTypes | Where-Object kind -eq 'enum').Count)")
    $lines.Add("- Exported repository-shaped contracts: $(@($publicContractTypes | Where-Object repositoryShaped).Count)")
    $lines.Add("- Contracts referencing domain entities: $(@($publicContractTypes | Where-Object domainEntityReference).Count)")
    foreach ($contractType in $publicContractTypes | Where-Object domainEntityReference) {
        $lines.Add(('- `{0}` references `{1}` in `{2}`' -f $contractType.name, ($contractType.entities -join '`, `'), $contractType.path))
    }
    if ($publicContractTypes.Count -eq 0) {
        $lines.Add('- No public declaration was found in the mapped abstraction areas.')
    } else {
        foreach ($contractType in @($publicContractTypes | Sort-Object kind, name | Select-Object -First 30)) {
            $lines.Add(('- `{0} {1}`' -f $contractType.kind, $contractType.name))
        }
        if ($publicContractTypes.Count -gt 30) { $lines.Add("- ... $($publicContractTypes.Count - 30) more type(s)") }
    }
    $lines.Add('')
    if ($moduleName -eq 'Users') {
        $legacyConsumerModules = @($usersContextReadiness.consumers.consumer | Sort-Object -Unique)
        $profileConsumerModules = @($usersProfileReadiness.consumers.consumer | Sort-Object -Unique)
        $lines.Add('## Extraction Readiness')
        $lines.Add('')
        $lines.Add("- Abstraction-owned profile-read consumers: $($usersProfileReadiness.readiness.productionConsumers) across $($profileConsumerModules.Count) group(s)")
        $lines.Add("- Implementation-owned `IUserContextService` consumers: $($usersContextReadiness.readiness.productionConsumers) across $($legacyConsumerModules.Count) group(s)")
        $lines.Add("- Consumers receiving the `User` aggregate: $($usersContextReadiness.readiness.aggregateConsumers)")
        $lines.Add("- Consumers with aggregate mutation access: $($usersContextReadiness.readiness.mutationConsumers)")
        $lines.Add("- Composition registrations: $($usersContextReadiness.readiness.compositionRegistrations)")
        $lines.Add("- Remaining blocker classes: $(@($usersContextReadiness.readiness.blockers).Count)")
        $lines.Add("- Extraction readiness: $(if (@($usersContextReadiness.readiness.blockers).Count) { 'partial; migrate legacy aggregate/mutation consumers' } else { 'ready by observed contract evidence' })")
        $lines.Add('')
        $lines.Add('| Consumer | Contract | Owning assembly | Methods/data | Access | Extraction |')
        $lines.Add('| --- | --- | --- | --- | --- | --- |')
        foreach ($consumerGroup in @($usersContextReadiness.consumers | Group-Object consumer | Sort-Object Name)) {
            $entries = @($consumerGroup.Group)
            $methods = @($entries.methods | Where-Object { $_ } | Sort-Object -Unique)
            $data = @($entries.returnedData | Where-Object { $_ } | Sort-Object -Unique)
            $access = @($entries.access | Sort-Object -Unique)
            $safe = @($entries | Where-Object { -not $_.extractionSafe }).Count -eq 0
            $lines.Add("| $($consumerGroup.Name) | IUserContextService | $($usersContextReadiness.owningAssembly) | $(if ($methods.Count) { $methods -join ', ' } else { 'constructor/registration only' }) => $(if ($data.Count) { $data -join ', ' } else { 'inherited or unresolved' }) | $($access -join ', ') | $(if ($safe) { 'safe' } else { 'migration-required' }) |")
        }
        $lines.Add('')
    }
    $lines.Add('## Focused Tests')
    $lines.Add('')
    $lines.Add('Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.')
    $lines.Add('')
    $lines.Add("Showing $($tests.Count) of $($matchedTests.Count) matching test files across $($layerCounts.Count) layers.")
    if ($tests.Count -eq 0) {
        $lines.Add('No test file with an exact module path/name match was found.')
    } else {
        foreach ($test in $tests) {
            $lines.Add(('- [{0}] `{1}`' -f $test.layer, $test.path))
        }
    }
    $lines.Add('')
    $lines.Add('## Working Rule')
    $lines.Add('')
    $lines.Add('Use this page for discovery only. Read the nearest scoped `AGENTS.md` and')
    $lines.Add('verify behavior in source code, tests, and API contract snapshots before')
    $lines.Add('changing the module.')

    $generatedFiles[$relativeOutputPath] = ($lines -join "`n") + "`n"
    $indexLines.Add("| [$moduleName]($slug.md) | $($boundary.role) | $($dependencies.Count) | $($contractDependencies.Count) | $($consumers.Count) | $($hostConsumers.Count) | $($boundary.enforcement) |")
}

$indexRelativePath = '.llm-wiki/generated/modules/index.md'
$generatedFiles[$indexRelativePath] = ($indexLines -join "`n") + "`n"

if ($Check) {
    $errors = [System.Collections.Generic.List[string]]::new()
    foreach ($entry in $generatedFiles.GetEnumerator()) {
        $absolutePath = Join-Path $repositoryRoot $entry.Key
        if (-not (Test-Path -LiteralPath $absolutePath)) {
            $errors.Add("Missing generated module page: $($entry.Key)")
            continue
        }
        if (-not (Test-LlmWikiTextEquivalent -ActualPath $absolutePath -ExpectedText $entry.Value)) {
            $errors.Add("Stale generated module page: $($entry.Key)")
        }
    }

    if (Test-Path -LiteralPath $outputRoot) {
        $actualGeneratedPaths = @(
            Get-ChildItem -LiteralPath $outputRoot -File -Filter '*.md' |
                ForEach-Object { ConvertTo-RepositoryPath $_.FullName }
        )
        foreach ($actualPath in $actualGeneratedPaths) {
            if (-not $generatedFiles.Contains($actualPath)) {
                $errors.Add("Unexpected generated module page: $actualPath")
            }
        }
    }

    if ($errors.Count -gt 0) {
        Write-Host "Generated application-module pages are stale ($($errors.Count) error(s)):"
        foreach ($errorMessage in $errors) {
            Write-Host " - $errorMessage"
        }
        Write-Host 'Regenerate with ./.llm-wiki/tools/Build-LlmWikiModulePages.ps1'
        exit 1
    }

    Write-Host "Generated application-module pages are current: $($moduleNames.Count) modules."
    Save-ModulePageCache
    return
}

if (-not (Test-Path -LiteralPath $outputRoot)) {
    New-Item -ItemType Directory -Path $outputRoot | Out-Null
}
foreach ($entry in $generatedFiles.GetEnumerator()) {
    $absolutePath = Join-Path $repositoryRoot $entry.Key
    Write-LlmWikiTextFileAtomically -Path $absolutePath -Content $entry.Value
}

Get-ChildItem -LiteralPath $outputRoot -File -Filter '*.md' |
    Where-Object { -not $generatedFiles.Contains((ConvertTo-RepositoryPath $_.FullName)) } |
    Remove-Item -Force

Write-Host "Generated $($moduleNames.Count) application-module pages and index."
Save-ModulePageCache
