if (-not (Test-Path Function:\Invoke-LlmWikiGitPathList)) {
    . (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
}

# A single full status supplies HEAD plus both tracked and untracked names.
# Only use records that describe the same paths as diff HEAD and ls-files.
function Get-LlmWikiSimpleWorktreeStatus([string]$RepositoryRoot) {
    $status = Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @(
        '--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false',
        'status', '--porcelain=v2', '--branch', '--no-ahead-behind', '--no-renames',
        '--untracked-files=all', '--ignore-submodules=none', '-z'
    ) -AllowedExitCode @(0, 129)
    if ($status.ExitCode -ne 0 -or $status.StandardError -or -not $status.StandardOutput.EndsWith([char]0)) { return }

    $head = $null
    $paths = [Collections.Generic.List[string]]::new()
    foreach ($record in $status.StandardOutput.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)) {
        if ($record.StartsWith('# ')) {
            if ($record -cmatch '^# branch\.oid ([0-9a-f]{40})$') { $head = $Matches[1] }
        } elseif ($record.StartsWith('? ')) {
            $paths.Add($record.Substring(2))
        } elseif ($record -cmatch '(?s)^1 (?:\.[MD]|[AMD]\.) N\.\.\. (?:\S+ ){5}(.+)$') {
            $paths.Add($Matches[1])
        } else {
            # In particular, a worktree edit can undo a staged edit completely.
            # Let Git compare to HEAD for mixed states, conflicts and submodules.
            return
        }
    }
    if ($head) {
        # Preserve Sort-Object -Unique's culture and leave normalization and
        # the choice between equivalent names to the original path parser.
        $ordered = [Collections.Generic.SortedSet[string]]::new($paths, [StringComparer]::CurrentCultureIgnoreCase)
        if ($ordered.Count -ne $paths.Count -or $status.StandardOutput.Contains('\') -or
            $status.StandardOutput.Contains('./') -or $status.StandardOutput.Contains([char]0xFEFF)) {
            return [pscustomobject]@{ head = $head; paths = @(ConvertFrom-LlmWikiGitPathOutput ($paths -join [char]0)) }
        }
        [pscustomobject]@{ head = $head; paths = [string[]]$ordered }
    }
}

function Get-LlmWikiSnapshotFileHasher {
    # Keep compiled artifacts in the tools checkout, even when scanning a
    # different repository that may not ignore .artifacts.
    $source = 'LlmWikiRuntimeTopologyScanner.cs'
    $loader = Join-Path $PSScriptRoot 'LlmWikiNativeCompilation.ps1'
    if (-not [IO.File]::Exists($loader) -or -not [IO.File]::Exists((Join-Path $PSScriptRoot $source))) { return }
    try {
        . $loader
        $toolsRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
        Get-LlmWikiCompiledToolType -RepositoryRoot $toolsRoot -SourceFile $source -ClassName FileHasher
    } catch {
        Write-Verbose "Using sequential snapshot hashing because the compiled helper is unavailable: $_"
    }
}

function Get-LlmWikiChangeSetSnapshot {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [string[]]$RelevantPath,
        [ref]$ContentHashesOut
    )

    # A failed read must terminate the probe before either output is published.
    $ErrorActionPreference = 'Stop'
    $normalizedRelevantPaths = @($RelevantPath | Where-Object { $_ } | ForEach-Object { ([string]$_).Replace('\', '/').TrimEnd('/') } | Sort-Object -Unique)
    $status = if ($normalizedRelevantPaths.Count -eq 0) { Get-LlmWikiSimpleWorktreeStatus $RepositoryRoot }
    if ($null -ne $status) {
        $head = $status.head
        $workspacePaths = $status.paths
    } else {
        $head = (Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @('rev-parse', 'HEAD') -FailureMessage 'Unable to resolve HEAD for the Wiki change-set snapshot.').Lines[0].Trim()
        $gitPathspecs = @(if ($normalizedRelevantPaths.Count -gt 0) {
            @($normalizedRelevantPaths + @('.llm-wiki/tools', '.llm-wiki/policies', '.llm-wiki/wiki.ps1') | Sort-Object -Unique)
        } else {
            @()
        })
        $workspacePaths = @(foreach ($batch in @(Split-LlmWikiPositiveGitPathspecBatch -Pathspec $gitPathspecs)) {
            # Both endpoints of a move affect a snapshot; rename detection hides the deletion.
            $diffArguments = @('diff', '--no-renames', '--name-only', '--diff-filter=ACMRD', 'HEAD', '--') + @($batch)
            $untrackedArguments = @('ls-files', '--others', '--exclude-standard', '--') + @($batch)
            Invoke-LlmWikiGitPathList -RepositoryRoot $RepositoryRoot -Arguments $diffArguments -FailureMessage 'Unable to resolve modified paths for the Wiki change-set snapshot.'
            Invoke-LlmWikiGitPathList -RepositoryRoot $RepositoryRoot -Arguments $untrackedArguments -FailureMessage 'Unable to resolve untracked paths for the Wiki change-set snapshot.'
        })
        $workspacePaths = @($workspacePaths | Sort-Object -Unique)
    }
    if ($normalizedRelevantPaths.Count -gt 0) {
        $workspacePaths = @($workspacePaths | Where-Object {
            $candidate = ([string]$_).Replace('\', '/').TrimEnd('/')
            if ($candidate.StartsWith('.llm-wiki/tools/', [StringComparison]::OrdinalIgnoreCase) -or
                $candidate.StartsWith('.llm-wiki/policies/', [StringComparison]::OrdinalIgnoreCase) -or
                $candidate -eq '.llm-wiki/wiki.ps1') { return $true }
            foreach ($relevantPath in $normalizedRelevantPaths) {
                if ($candidate -eq $relevantPath -or
                    $candidate.StartsWith("$relevantPath/", [StringComparison]::OrdinalIgnoreCase) -or
                    $relevantPath.StartsWith("$candidate/", [StringComparison]::OrdinalIgnoreCase)) { return $true }
            }
            return $false
        })
    }

    # Share content hashes only within this scan. The public snapshot stays unchanged.
    if ($null -ne $ContentHashesOut) {
        $contentHashes = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    }
    # Keep small edits off the compilation and worker startup path.
    $hasher = if ($workspacePaths.Count -ge 64) { Get-LlmWikiSnapshotFileHasher }
    $hashes = $null
    if ($null -ne $hasher) {
        $hashes = $hasher::HashRawFiles($RepositoryRoot, $workspacePaths)
    }
    $material = [Collections.Generic.List[string]]::new()
    $material.Add("head=$head")
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        for ($i = 0; $i -lt $workspacePaths.Count; $i++) {
            $path = $workspacePaths[$i]
            if ($null -ne $hashes) {
                $contentHash = $hashes[$i]
            } else {
                $absolutePath = [IO.Path]::Combine($RepositoryRoot, $path)
                $contentHash = if ([IO.File]::Exists($absolutePath)) {
                    $stream = [IO.File]::OpenRead($absolutePath)
                    try { [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
                    finally { $stream.Dispose() }
                } else { '<missing>' }
            }
            if ($null -ne $ContentHashesOut) { $contentHashes[$path] = $contentHash }
            $material.Add("$path=$contentHash")
        }
        $fingerprint = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($material -join "`n"))) -replace '-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }

    if ($null -ne $ContentHashesOut) { $ContentHashesOut.Value = $contentHashes }
    [pscustomobject]@{
        head = $head
        fingerprint = $fingerprint
        changedPaths = [string[]]$workspacePaths
        createdAtUtc = [DateTime]::UtcNow.ToString('o')
        relevantPaths = [string[]]$normalizedRelevantPaths
    }
}
