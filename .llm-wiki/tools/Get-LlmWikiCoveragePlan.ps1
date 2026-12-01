[CmdletBinding()]
param(
    [Alias('PlannedPath')][string[]]$ProposedPath,
    [string]$Query,
    [ValidateSet('Text', 'Json')][string]$Format = 'Text'
)

$ErrorActionPreference = 'Stop'
$wikiRoot = Split-Path -Parent $PSScriptRoot
$repositoryRoot = (Resolve-Path (Join-Path $wikiRoot '..')).Path
$paths = @($ProposedPath | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | ForEach-Object { ([string]$_).Replace('\', '/') -replace '^\./', '' } | Sort-Object -Unique)
if ($paths.Count -eq 0) { throw "coverage-plan requires -PlannedPath for the test or production source under investigation." }
if (@($paths | Where-Object { [IO.Path]::IsPathRooted($_) -or $_ -match '(^|/)\.\.(/|$)' }).Count -gt 0) { throw 'Coverage paths must be relative to the repository root.' }
. (Join-Path $PSScriptRoot 'LlmWikiFrontendTestRunner.ps1')
$browserPaths = @($paths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/e2e/.+\.spec\.ts$' })
if ($browserPaths.Count -gt 0) {
    if ($browserPaths.Count -ne $paths.Count) { throw 'Request separate browser-scenario and unit-coverage plans.' }
    $package = Get-Content -LiteralPath (Join-Path $repositoryRoot 'FoodDiary.Web.Client/package.json') -Raw | ConvertFrom-Json
    $checks = @(foreach ($path in $browserPaths) {
        foreach ($check in (Get-LlmWikiFrontendBrowserCheck -RepositoryRoot $repositoryRoot -Path $path -Package $package -AllowLiveSuite)) {
            [pscustomobject]@{ path = $path; check = $check }
        }
    })
    $plans = @(foreach ($group in @($checks | Group-Object { $_.check.command })) {
        $check = $group.Group[0].check
        $isSuite = $check.browserGranularity -eq 'suite'
        $commands = if ($isSuite) { @{ focusedTest = $null; suiteTest = $check.command; coverage = $null } } else { @{ focusedTest = $check.command; coverage = $null } }
        [pscustomobject]@{ scope = @{ paths = @($group.Group.path); framework = 'playwright'; granularity = $check.browserGranularity; selection = $check.reason; optIn = $isSuite }; commands = $commands; commandEvidence = $check.commandEvidence }
    })
    $notes = @('These browser scenarios have a verified Playwright runner but no configured code-coverage collector. Use an Angular unit-test coverage plan for source coverage; browser execution alone does not prove it.')
    if (@($plans | Where-Object { $_.scope.optIn }).Count -gt 0) { $notes += 'The owned client-live launcher is opt-in, prepares a synthetic runtime by default, and runs its whole suite without a spec filter.' }
    if (@($plans | Where-Object { $_.scope.granularity -eq 'spec-subset' }).Count -gt 0) { $notes += 'Some Playwright runners select a subset of their spec. Use all applicable plans to run the listed scenarios.' }
    $notes += @($checks | ForEach-Object { if ($_.check.PSObject.Properties['browserWarning']) { $_.check.browserWarning } } | Where-Object { $_ } | Sort-Object -Unique)
    $result = @{ schemaVersion = 1; scope = @{ paths = $paths; query = $Query; framework = 'playwright' }; plans = $plans; commands = $(if ($plans.Count -eq 1) { $plans[0].commands } else { $null }); notes = $notes }
    if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 10; return }
    foreach ($plan in $plans) {
        if ($plan.scope.optIn) { Write-Host "Opt-in browser suite: $($plan.commands.suiteTest)" }
        else { Write-Host "Browser scenario: $($plan.commands.focusedTest)" }
    }
    $result.notes | ForEach-Object { Write-Host $_ }
    return
}

$frontendPaths = @($paths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/.+\.(?:spec\.)?ts$' })
if ($frontendPaths.Count -gt 0) {
    if ($frontendPaths.Count -ne $paths.Count) { throw 'Request separate coverage plans for frontend and backend paths so both execution boundaries remain explicit.' }
    $package = Get-Content -LiteralPath (Join-Path $repositoryRoot 'FoodDiary.Web.Client/package.json') -Raw | ConvertFrom-Json
    $workspace = Get-Content -LiteralPath (Join-Path $repositoryRoot 'FoodDiary.Web.Client/angular.json') -Raw | ConvertFrom-Json
    $projects = @($workspace.projects.PSObject.Properties | Sort-Object { ([string]$_.Value.sourceRoot).Length } -Descending)
    $selected = foreach ($path in $frontendPaths) {
        $relative = $path.Substring('FoodDiary.Web.Client/'.Length)
        $project = @($projects | Where-Object { $relative.StartsWith(([string]$_.Value.sourceRoot).TrimEnd('/') + '/', [StringComparison]::Ordinal) } | Select-Object -First 1)
        if ($project.Count -ne 1 -or $project[0].Value.architect.test.builder -ne '@angular/build:unit-test') { throw "No supported Angular test project owns '$path'." }
        if (-not [IO.File]::Exists((Join-Path $repositoryRoot $path))) { throw "Coverage source does not exist: $path" }
        $script = @($package.scripts.PSObject.Properties | Where-Object { $_.Name -like 'test:coverage:*' -and [string]$_.Value -match ('^ng test ' + [regex]::Escape($project[0].Name) + '(?:\s|$)') -and [string]$_.Value -match '--configuration=coverage(?:\s|$)' } | Select-Object -First 1)
        if ($script.Count -ne 1) { throw "No package.json coverage script exists for Angular project '$($project[0].Name)'." }
        if (-not $package.scripts.PSObject.Properties[$script[0].Name.Replace('test:coverage:', 'test:ci:')]) { throw "No focused test script exists for '$($project[0].Name)'." }
        [pscustomobject]@{ path = $path; relative = $relative; project = $project[0].Name; script = $script[0].Name }
    }
    $plans = @(foreach ($group in @($selected | Group-Object project)) {
        $includes = @($group.Group | Where-Object relative -match '\.spec\.ts$' | ForEach-Object { '--include=' + $_.relative }) -join ' '
        $arguments = if ($includes) { " -- $includes" } else { '' }
        [pscustomobject][ordered]@{
            scope = [ordered]@{ paths = @($group.Group.path); testProject = $group.Name; integration = $false; framework = 'angular' }
            commands = [ordered]@{ focusedTest = "cd FoodDiary.Web.Client && npm run $($group.Group[0].script.Replace('test:coverage:', 'test:ci:'))$arguments"; coverage = "cd FoodDiary.Web.Client && npm run $($group.Group[0].script)$arguments" }
            commandEvidence = "FoodDiary.Web.Client/package.json:$($group.Group[0].script); angular.json:$($group.Name)=@angular/build:unit-test"
        }
    })
    $result = [ordered]@{
        schemaVersion = 1; scope = [ordered]@{ paths = $paths; query = $Query; framework = 'angular' }; plans = $plans
        commands = $(if ($plans.Count -eq 1) { $plans[0].commands } else { $null })
        notes = @('Run each plan from the repository root. Spec paths constrain execution with Angular --include; production-only paths retain project coverage.', 'Coverage proves execution, not assertion quality. Backend coverage is a separate request.')
    }
    if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 10; return }
    foreach ($plan in $plans) { Write-Host "Coverage plan: $($plan.scope.testProject) [Angular]"; Write-Host "Focused: $($plan.commands.focusedTest)"; Write-Host "Coverage: $($plan.commands.coverage)" }
    return
}

function Find-NearestProject([string]$RelativePath) {
    $candidate = Join-Path $repositoryRoot $RelativePath
    $item = Get-Item -LiteralPath $candidate -ErrorAction Stop
    if ($item -is [IO.FileInfo] -and $item.Extension -eq '.csproj') { return $item.FullName }
    $directory = if ($item -is [IO.FileInfo]) { $item.DirectoryName } else { $item.FullName }
    $rootPrefix = $repositoryRoot.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    while ($directory -and $directory.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        $projects = @(Get-ChildItem -LiteralPath $directory -Filter '*.csproj' -File -ErrorAction SilentlyContinue)
        if ($projects.Count -gt 1) { throw "Multiple projects own '$RelativePath'. Include an explicit test project path." }
        if ($projects.Count -eq 1) { return $projects[0].FullName }
        $parent = Split-Path -Parent $directory
        if ($parent -eq $directory) { break }
        $directory = $parent
    }
    return $null
}

$powerShellTests = @($paths | Where-Object { $_ -cmatch '^(?:\.llm-wiki/tools|scripts)/Test-[A-Za-z0-9_.-]+\.ps1$' })
$nodeTests = @($paths | Where-Object { $_ -cmatch '^(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.(?:spec|test)\.[cm]?js$' -and $_ -notmatch '(^|/)(?:node_modules|\.artifacts|bin|obj|dist|coverage)(/|$)' })
$scriptPlans = @(foreach ($path in $powerShellTests) {
    if (-not [IO.File]::Exists((Join-Path $repositoryRoot $path))) { throw "PowerShell test does not exist: $path" }
    [pscustomobject]@{ scope = @{ paths = @($path); framework = 'powershell' }; commands = @{ focusedTest = "pwsh -NoProfile -File $path"; coverage = $null } }
}
if ($nodeTests.Count -gt 0) {
    foreach ($path in $nodeTests) {
        $sourceText = [IO.File]::ReadAllText((Join-Path $repositoryRoot $path))
        if ($sourceText -cnotmatch '(?m)^[ \t]*(?:import[ \t]+(?:[^''";]*?\bfrom\s*)?|(?:(?:const|let|var)\s+[^;=]+=\s*)?require\s*\(\s*)[''"]node:test[''"]') {
            throw "No verified Node built-in test runner owns '$path'."
        }
    }
    [pscustomobject]@{ scope = @{ paths = $nodeTests; framework = 'node' }; commands = @{ focusedTest = "node --test $($nodeTests -join ' ')"; coverage = $null } }
})

$dotNetSources = @($paths | Where-Object { $_ -notin $powerShellTests -and $_ -notin $nodeTests -and $_ -match '(^|/)tests(?:/|$)|Tests?\.cs$' })
$dotNetTargets = @(foreach ($path in $dotNetSources) {
    $project = Find-NearestProject $path
    if (-not $project) { throw "No test project owns '$path'." }
    $sourceText = if ($path -match '\.cs$') { [IO.File]::ReadAllText((Join-Path $repositoryRoot $path)) } else { '' }
    $namespace = if ($sourceText -match '(?m)^\s*namespace\s+([^;{\s]+)') { $Matches[1] } else { '' }
    $class = if ($sourceText -match '(?m)\bclass\s+([A-Za-z_][A-Za-z0-9_]*)') { $Matches[1] } else { '' }
    [pscustomobject]@{
        path = $path
        project = $project.Substring($repositoryRoot.Length).TrimStart('\', '/').Replace('\', '/')
        testType = $(if ($class) { @($namespace, $class | Where-Object { $_ }) -join '.' } else { '' })
    }
})
$projectGroups = @($dotNetTargets | Group-Object project)
$dotNetPlans = @(foreach ($group in $projectGroups) {
    $testProject = $group.Name
    $testTypes = @($group.Group.testType | Where-Object { $_ } | Sort-Object -Unique)
    $testFilter = if ($testTypes.Count -gt 0 -and '' -notin $group.Group.testType) {
        $expression = ($testTypes | ForEach-Object { "FullyQualifiedName~$_" }) -join '|'
        " --filter `"$expression`""
    } else { '' }
    $targetArguments = "test `"$testProject`" --no-restore$testFilter"
    $resultRoot = '.artifacts/coverage-investigation'
    $projectSuffix = if ($projectGroups.Count -gt 1) { '-' + ($testProject -replace '\.csproj$', '' -replace '[^A-Za-z0-9.-]+', '-') } else { '' }
    [pscustomobject][ordered]@{
        scope = [ordered]@{
            paths = @($group.Group.path); framework = 'dotnet'; testProject = $testProject
            granularity = $(if ($testFilter) { 'test-type' } else { 'project' })
            testFilter = $(if ($testFilter) { $testTypes -join '|' } else { '' })
            integration = $testProject -match 'IntegrationTests'
        }
        commands = [ordered]@{
            focusedTest = "dotnet $targetArguments"
            xplatCoverage = "dotnet $targetArguments --settings coverage.runsettings --collect:`"XPlat Code Coverage`" --results-directory `"$resultRoot/xplat$projectSuffix`""
            dotCover = "dotCover cover --target-executable=dotnet --target-arguments='$targetArguments' --target-working-directory='$repositoryRoot' --output='$resultRoot/dotcover$projectSuffix.dcvr' --report-type=DetailedXML --exclude-assemblies='*.Tests;*.IntegrationTests'"
        }
    }
})
$plans = @($dotNetPlans + $scriptPlans)
if ($plans.Count -eq 0) { throw 'coverage-plan could not infer a test runner. Include the exact test file in -PlannedPath.' }
$plannedPaths = @($plans | ForEach-Object { $_.scope.paths })
$unmappedPaths = @($paths | Where-Object { $_ -notin $plannedPaths })
$frameworks = @($plans.scope.framework | Sort-Object -Unique)
$scope = [ordered]@{ paths = $paths; query = $Query; framework = $(if ($frameworks.Count -eq 1) { $frameworks[0] } else { 'mixed' }) }
if ($plans.Count -eq 1 -and $dotNetPlans.Count -eq 1) {
    foreach ($key in @('testProject', 'granularity', 'testFilter', 'integration')) { $scope[$key] = $plans[0].scope[$key] }
}
$result = [ordered]@{
    schemaVersion = 1; scope = $scope; plans = $plans
    commands = $(if ($plans.Count -eq 1) { $plans[0].commands } else { $null })
    unmappedPaths = $unmappedPaths
    notes = @(
        'Run each plan from the repository root.'
        $(if ($dotNetPlans.Count -gt 0) { 'Build or restore first when --no-restore is not valid. .NET coverage uses the repository settings; dotCover uses an explicit target working directory.' })
        $(if (@($dotNetPlans | Where-Object { $_.scope.granularity -eq 'test-type' }).Count -gt 0) { '.NET filters select test types. A partial test type includes methods declared in its other files.' })
        $(if (@($dotNetPlans | Where-Object { $_.scope.integration }).Count -gt 0) { 'Start the required infrastructure before running integration tests.' })
        $(if ($scriptPlans.Count -gt 0) { 'PowerShell and Node commands run the selected tests. No repository coverage collector is configured for these plans.' })
        $(if ($unmappedPaths.Count -gt 0) { "No verified runner was resolved for these requested paths: $($unmappedPaths -join ', ')." })
        'Coverage proves execution, not assertion quality; inspect uncovered production lines and mutation/branch behavior separately.'
    )
}
if ($Format -eq 'Json') { $result | ConvertTo-Json -Depth 10; return }
foreach ($plan in $plans) {
    Write-Host "Test plan [$($plan.scope.framework)]: $($plan.scope.paths -join ', ')"
    Write-Host "Focused: $($plan.commands.focusedTest)"
    if ($plan.scope.framework -eq 'dotnet') {
        Write-Host "XPlat:   $($plan.commands.xplatCoverage)"
        Write-Host "dotCover: $($plan.commands.dotCover)"
    }
}
foreach ($note in $result.notes) { Write-Host " - $note" }
