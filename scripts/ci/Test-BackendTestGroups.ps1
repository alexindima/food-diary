[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot 'Invoke-BackendTests.ps1'
$planPath = Join-Path $PSScriptRoot 'backend-test-groups.json'
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$plan = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
$split = $plan.groups | Where-Object name -CEQ 'integration-4'
foreach ($entry in $plan.groups) {
    $result = & $runner -Group $entry.name -PlanOnly
    if ($entry.name -ceq 'integration-4') {
        if ($result.Projects.Count -ne 1 -or $result.Projects[0] -cne $split.splitProject) { throw 'Wrong split project.' }
        $include = $result.Filter
    } else {
        if (($result.Projects -join '|') -cne ($entry.projects -join '|')) { throw 'Selected projects differ from the plan.' }
        if ($entry.name -ceq 'integration-1') { $exclude = $result.Filter }
        elseif ($result.Filter) { throw "Unexpected test filter for $($entry.name)." }
    }
    Write-Host "$($entry.name): $($result.Projects.Count) projects; complete partition: $($result.TotalProjects)"
}

# OR of exact class segments and its De Morgan complement also cover future classes.
if ($include -cne (($split.classes | ForEach-Object { "FullyQualifiedName~.${_}." }) -join '|') -or
    $exclude -cne (($split.classes | ForEach-Object { "FullyQualifiedName!~.${_}." }) -join '&')) {
    throw 'PostgreSQL test partitions must be complementary.'
}

# Keep process/database tests out of the early lane, including mixed projects
# whose .csproj names do not advertise their integration tests.
foreach ($project in ($plan.groups | Where-Object name -EQ 'fast').projects) {
    $directory = Split-Path (Join-Path $repositoryRoot $project)
    $sources = Get-ChildItem -LiteralPath $directory -Filter '*.cs' -Recurse -File |
        Where-Object { $_.FullName -notmatch '[/\\](bin|obj)[/\\]' }
    foreach ($source in $sources) {
        $content = Get-Content -LiteralPath $source.FullName -Raw
        if ($content -match 'RequiresDocker|Testcontainers|\[PowerShellFact|Category["'']\s*,\s*["''](?:Integration|Slow)') {
            throw "Slow dependency in fast project $project`: $($source.Name). Move the whole project to a slow group."
        }
    }
}

$tempRoot = Join-Path $repositoryRoot ".artifacts/backend-ci-plan-tests/$([Guid]::NewGuid().ToString('N'))"
[void](New-Item -ItemType Directory -Force -Path $tempRoot)
function Assert-Rejected([string]$Name, [scriptblock]$Mutate, [string]$ExpectedError) {
    $candidate = Get-Content -LiteralPath $planPath -Raw | ConvertFrom-Json
    & $Mutate $candidate
    $candidatePath = Join-Path $tempRoot "$Name.json"
    $candidate | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $candidatePath
    try {
        & $runner -Group fast -PlanPath $candidatePath -PlanOnly | Out-Null
    } catch {
        if ($_.Exception.Message -notlike "*$ExpectedError*") { throw }
        Write-Host "Rejected $Name as expected."
        return
    }
    throw "Invalid plan was accepted: $Name"
}

Assert-Rejected 'duplicate-project' { param($p) $p.groups[1].projects += $p.groups[0].projects[0] } 'Duplicate test project'
Assert-Rejected 'missing-project' { param($p) $p.groups[0].projects = @($p.groups[0].projects | Select-Object -Skip 1) } 'Unassigned test projects'
Assert-Rejected 'unknown-project' { param($p) $p.groups[0].projects += '../Unknown.Tests.csproj' } 'Unknown test project'
Assert-Rejected 'duplicate-group' { param($p) $p.groups[1].name = $p.groups[0].name } 'Unknown or duplicate test group'
Assert-Rejected 'missing-group' { param($p) $p.groups = @($p.groups | Select-Object -SkipLast 1) } 'required backend test group is missing'
Assert-Rejected 'empty-group' { param($p) $p.groups[0].projects = @() } 'Empty test group'
Assert-Rejected 'unknown-schema' { param($p) $p.schemaVersion = 2 } 'Unsupported backend test plan schema'
Assert-Rejected 'wrong-split-project' { param($p) ($p.groups | Where-Object name -EQ 'integration-4').splitProject = $p.groups[1].projects[0] } 'Only the shared PostgreSQL suite'
Assert-Rejected 'empty-split' { param($p) ($p.groups | Where-Object name -EQ 'integration-4').classes = @() } 'Empty split class list'
Assert-Rejected 'duplicate-split-class' { param($p) ($p.groups | Where-Object name -EQ 'integration-4').classes = @('Same', 'same') } 'Invalid or duplicate split class'
Assert-Rejected 'raw-split-filter' { param($p) ($p.groups | Where-Object name -EQ 'integration-4').classes = @('A|B') } 'Invalid or duplicate split class'
Write-Host 'Backend test partition checks passed.'
& (Join-Path $PSScriptRoot '../Test-DockerReadiness.ps1')
