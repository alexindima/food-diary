[CmdletBinding()]
param(
    [ValidateSet('core', 'governed', 'experimental')]
    [string]$Tier = 'core',
    [switch]$Detailed
)

$ErrorActionPreference = 'Stop'
$registryPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'policies/command-registry.json'
$registry = Get-Content -LiteralPath $registryPath -Raw | ConvertFrom-Json
$selectedTier = @($registry.tiers | Where-Object id -eq $Tier)
if ($selectedTier.Count -ne 1) {
    throw "Command registry must contain exactly one '$Tier' tier."
}

Write-Host 'FoodDiary LLM Wiki'
Write-Host ''
if ($Detailed) {
    Write-Host 'Detailed command catalog:'
    foreach ($registryTier in @($registry.tiers)) {
        Write-Host ''
        Write-Host "$($registryTier.id): $($registryTier.description)"
        if ($registryTier.id -eq 'experimental') {
            Write-Host '  Optional diagnostics, measurements and orchestration. Ordinary module changes use the core workflow.'
        }
        foreach ($command in @($registryTier.commands)) {
            Write-Host "  ./.llm-wiki/wiki.ps1 $command"
        }
    }
    exit 0
}
if ($Tier -eq 'core') {
    Write-Host 'For a local question, start with context or trace. Use <command> -Help for parameters.'
    Write-Host ''
    Write-Host 'Cross-module example (RecentItems and Meals)'
    Write-Host '  Find the owner, inspect callers, then check integration gaps and plan tests.'
    foreach ($example in $selectedTier[0].crossModuleExamples) {
        Write-Host "  ./.llm-wiki/wiki.ps1 $example"
    }
    Write-Host '  Confirm each dependency in source before adding a downstream module to the change.'
    Write-Host ''
    Write-Host 'Daily actions (update -AffectedOnly refreshes affected indexes)'
} else {
    Write-Host "$($selectedTier[0].id) ($($selectedTier[0].description))"
}
foreach ($entry in @($selectedTier[0].helpEntries)) {
    Write-Host "  ./.llm-wiki/wiki.ps1 $entry"
}
Write-Host ''
Write-Host 'Command stability tiers: core, governed, experimental.'
Write-Host 'Administrative and compatibility commands:'
Write-Host '  ./.llm-wiki/wiki.ps1 help -Detailed'
