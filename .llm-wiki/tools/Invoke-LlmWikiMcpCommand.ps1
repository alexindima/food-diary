[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Command,
    [Parameter(Mandatory)][string]$RequestFile,
    [Parameter(Mandatory)][string]$WikiPath
)

$ErrorActionPreference = 'Stop'
$request = [IO.File]::ReadAllText((Resolve-Path -LiteralPath $RequestFile), [Text.Encoding]::UTF8) | ConvertFrom-Json
if ($request.schemaVersion -ne 1 -or $null -eq $request.arguments) {
    throw 'Unsupported MCP Wiki command request schema.'
}
$arguments = @{}
foreach ($property in $request.arguments.PSObject.Properties) {
    $arguments[$property.Name] = $property.Value
}
function Rename-McpArgument([hashtable]$Values, [string]$From, [string]$To) {
    if ($Values.ContainsKey($From)) {
        $Values[$To] = $Values[$From]
        $Values.Remove($From)
    }
}
function Select-McpArguments([hashtable]$Values, [string[]]$Names) {
    $selected = @{}
    foreach ($name in $Names) {
        if ($Values.ContainsKey($name)) { $selected[$name] = $Values[$name] }
    }
    $selected
}

switch ($Command) {
    'graph-build' {
        # The server already has its own in-process reader. The public CLI
        # still prepares the separate PowerShell reader on a normal build.
        if ($arguments['Format'] -ne 'Json' -or
            @($arguments.Keys | Where-Object { $_ -notin @('Format', 'IfStale') }).Count -gt 0) {
            & $WikiPath $Command -RequestFile $RequestFile
            break
        }
        $graphArguments = @((Join-Path $PSScriptRoot 'code-graph.mjs'), 'build', '--timings')
        if ($arguments['IfStale'] -eq $true) { $graphArguments += '--reuse-current' }
        & node @graphArguments
        if ($LASTEXITCODE -ne 0) { throw "Code graph refresh failed with exit code $LASTEXITCODE." }
    }
    'brief' {
        Rename-McpArgument $arguments 'Objective' 'Intent'
        $briefArguments = Select-McpArguments $arguments @(
            'BaseRef', 'HeadRef', 'ChangedPath', 'ProposedPath', 'Intent',
            'CompiledIndexSource', 'SkipQueryCache', 'Format', 'Compact', 'SkipTestPlan', 'Limit'
        )
        # The MCP service caches this component by scope, policy and graph fingerprint,
        # then rechecks the worktree. Do not repeat Git probes for a second cache.
        if ($briefArguments['Compact'] -and $briefArguments['SkipTestPlan'] -and
            ($briefArguments['ProposedPath'] -or $briefArguments['ChangedPath']) -and
            -not $briefArguments.ContainsKey('SkipQueryCache')) {
            $briefArguments.SkipQueryCache = $true
        }
        & (Join-Path $PSScriptRoot 'Get-LlmWikiTaskBrief.ps1') @briefArguments
    }
    'test-plan' {
        if ([bool]$arguments['Fast']) {
            $fastArguments = Select-McpArguments $arguments @('ChangedPath', 'ProposedPath', 'Limit', 'Format', 'SkipRefresh')
            & (Join-Path $PSScriptRoot 'Get-LlmWikiGraphTestPlan.ps1') @fastArguments
        } else {
            Rename-McpArgument $arguments 'Objective' 'Intent'
            $arguments.Remove('Fast')
            # A restarted server can reuse a pending plan. Explicit check evidence
            # and mutable baseline refs still require a fresh plan.
            if ($arguments['Format'] -eq 'Json' -and -not $arguments['HeadRef'] -and
                ($arguments['ProposedPath'] -or $arguments['ChangedPath']) -and
                -not $arguments.ContainsKey('SkipQueryCache')) {
                if ($arguments['ExecutedCheck'] -or ($arguments['BaseRef'] -and $arguments['BaseRef'] -cnotmatch '^(HEAD|[0-9a-f]{40})$')) {
                    $arguments.SkipQueryCache = $true
                } else {
                    $arguments.McpScopedPlan = $true
                }
            }
            & (Join-Path $PSScriptRoot 'Get-LlmWikiTestPlan.ps1') @arguments
        }
    }
    default {
        & $WikiPath $Command -RequestFile $RequestFile
    }
}
