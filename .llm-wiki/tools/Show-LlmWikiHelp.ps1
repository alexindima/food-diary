[CmdletBinding()]
param(
    [ValidateSet('all', 'core', 'governed', 'experimental')]
    [string]$Tier = 'all',
    [switch]$Detailed,
    [ValidateSet('Text', 'Json')][string]$Format = 'Text'
)

$ErrorActionPreference = 'Stop'
$registryPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'policies/command-registry.json'
$registry = Get-Content -LiteralPath $registryPath -Raw | ConvertFrom-Json
$selected = @($registry.tiers | Where-Object { $Tier -eq 'all' -or $_.id -eq $Tier })
$groups = [ordered]@{}
if ($Detailed -or $Tier -eq 'experimental') {
    $commands = @(& (Join-Path $PSScriptRoot 'Show-LlmWikiCommandHelp.ps1') -Command $selected.commands -Format Object)
    foreach ($group in ($commands | Group-Object group)) { $groups[$group.Name] = $group.Count }
}
if ($Detailed) {
    if ($Format -eq 'Json') {
        [pscustomobject]@{ tier = $Tier; groups = $groups; commands = $commands } | ConvertTo-Json -Depth 8
        return
    }
    Write-Host 'Detailed command catalog:'
    foreach ($registryTier in $selected) {
        Write-Host ''
        Write-Host "$($registryTier.id): $($registryTier.description)"
        foreach ($group in ($commands | Where-Object tier -eq $registryTier.id | Group-Object group)) {
            if ($registryTier.id -eq 'experimental') {
                Write-Host "  $($group.Name) ($($group.Count))"
                if ($group.Name -eq 'frozen') { Write-Host '  Compatibility only. Avoid new dependencies on these routes.' }
            }
            foreach ($entry in $group.Group) {
                Write-Host "  ./.llm-wiki/wiki.ps1 $($entry.command) -Help"
            }
        }
    }
    return
}
$summary = $selected[0]
if ($Format -eq 'Json') {
    $examples = @($summary.helpEntries)
    if ($summary.id -eq 'core') { $examples = @($summary.crossModuleExamples) + $examples }
    [pscustomobject]@{
        tier = $summary.id
        description = $summary.description
        groups = $groups
        examples = @($examples | Where-Object { $_ })
    } | ConvertTo-Json -Depth 5
    return
}
Write-Host 'FoodDiary LLM Wiki'
Write-Host ''
if ($summary.id -eq 'core') {
    Write-Host 'For a local question, start with context or trace. Use <command> -Help for parameters.'
    Write-Host ''
    Write-Host 'Cross-module example (RecentItems and Meals)'
    Write-Host '  Find the owner, inspect callers, then check integration gaps and plan tests.'
    foreach ($example in $summary.crossModuleExamples) {
        Write-Host "  ./.llm-wiki/wiki.ps1 $example"
    }
    Write-Host '  Confirm each dependency in source before adding a downstream module to the change.'
    Write-Host ''
    Write-Host 'Daily actions. Use develop for bounded changes and start for larger work.'
} else {
    Write-Host "$($summary.id) ($($summary.description))"
    foreach ($key in $groups.Keys) { Write-Host "  $key ($($groups[$key]))" }
    if ($summary.id -eq 'experimental') {
        Write-Host 'Frozen routes remain callable for compatibility. See docs/ai/WIKI_COMMANDS.md.'
    }
}
foreach ($entry in $summary.helpEntries) {
    Write-Host "  ./.llm-wiki/wiki.ps1 $entry"
}
Write-Host ''
Write-Host 'Command stability tiers: core, governed, experimental.'
Write-Host 'Filter with help -Tier governed or help -Tier experimental. Add -Format Json for tools.'
Write-Host 'Administrative and compatibility commands:'
Write-Host '  ./.llm-wiki/wiki.ps1 help -Detailed'
