Set-StrictMode -Version Latest

function Wait-LlmWikiGitProcess {
    param([Diagnostics.Process]$Process, [Threading.Tasks.Task]$OutputTask, [Threading.Tasks.Task]$ErrorTask, [int]$TimeoutSeconds = 120)
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $null = $Process.StartTime
    while (-not $Process.HasExited -or -not $OutputTask.IsCompleted -or -not $ErrorTask.IsCompleted) {
        if ($timer.Elapsed.TotalSeconds -ge $TimeoutSeconds) {
            if (-not (Test-Path Function:Stop-LlmWikiProcessTree) -and [IO.File]::Exists((Join-Path $PSScriptRoot 'LlmWikiProcess.ps1'))) { . (Join-Path $PSScriptRoot 'LlmWikiProcess.ps1') }
            try {
                if (Test-Path Function:Stop-LlmWikiProcessTree) { Stop-LlmWikiProcessTree $Process }
                elseif (-not $Process.HasExited) {
                    if ($PSVersionTable.PSVersion.Major -ge 7) { $Process.Kill($true) } else { $Process.Kill() }
                }
            } finally { $Process.StandardOutput.Dispose(); $Process.StandardError.Dispose() }
            throw "Git command timed out after ${TimeoutSeconds}s (including output drain)."
        }
        if ($Process.HasExited) { Start-Sleep -Milliseconds 1 } else { $null = $Process.WaitForExit(20) }
    }
}

function Clear-LlmWikiGitRepositoryEnvironment([Diagnostics.ProcessStartInfo]$StartInfo) {
    # A caller such as a Git hook may target another checkout. Scope isolation
    # belongs to the child process; preserve the caller's environment and config.
    foreach ($name in @('GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
        'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_PREFIX',
        'GIT_INTERNAL_SUPER_PREFIX', 'GIT_IMPLICIT_WORK_TREE', 'GIT_SHALLOW_FILE',
        'GIT_GRAFT_FILE', 'GIT_REPLACE_REF_BASE', 'GIT_NAMESPACE')) {
        $StartInfo.EnvironmentVariables.Remove($name)
    }
}

function Get-LlmWikiGitDirectory([string]$RepositoryRoot) {
    # Linked worktrees and submodules have a .git file. Keep Git responsible
    # for resolving their private directories and any nonstandard layout.
    $directory = [IO.Path]::Combine($RepositoryRoot, '.git')
    if ([IO.Path]::IsPathRooted($directory) -and [IO.File]::Exists([IO.Path]::Combine($directory, 'HEAD'))) {
        return $directory
    }
    return (Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @(
        'rev-parse', '--absolute-git-dir'
    ) -FailureMessage 'Unable to resolve the Git directory for the Wiki.').Lines[0].Trim()
}

function Get-LlmWikiSourceInventory {
    param([Parameter(Mandatory)][string]$RepositoryRoot)

    # Include new source files, exclude ignored build/dependency trees before
    # visiting the filesystem, and omit tracked paths deleted in this checkout.
    @(Invoke-LlmWikiGitPathList -RepositoryRoot $RepositoryRoot -Arguments @(
        'ls-files', '--cached', '--others', '--exclude-standard'
    ) | Where-Object { [IO.File]::Exists((Join-Path $RepositoryRoot $_)) })
}

function Split-LlmWikiPositiveGitPathspecBatch {
    [CmdletBinding()]
    param([AllowEmptyCollection()][string[]]$Pathspec = @())

    # This helper is for repository path scopes, not arbitrary Git pathspec
    # expressions: exclusions must not be split away from their positive scope.
    $maximumBatchLength = 12000
    $batches = [Collections.Generic.List[object]]::new()
    $batch = [Collections.Generic.List[string]]::new()
    $batchLength = 0
    foreach ($path in $Pathspec) {
        if ($path.StartsWith(':')) { throw 'Scoped Git batching accepts repository paths, not magic pathspec expressions.' }
        # Reserve double length for quoting/escaping, below Windows argv limits.
        $argumentLength = (2 * $path.Length) + 3
        if ($argumentLength -gt $maximumBatchLength) { throw 'A repository path exceeds the safe Git command-line argument length.' }
        if ($batch.Count -gt 0 -and $batchLength + $argumentLength -gt $maximumBatchLength) {
            $batches.Add($batch.ToArray())
            $batch.Clear()
            $batchLength = 0
        }
        $batch.Add($path)
        $batchLength += $argumentLength
    }
    # An empty scope enumerates the whole repository exactly once.
    if ($batch.Count -gt 0 -or $batches.Count -eq 0) { $batches.Add($batch.ToArray()) }
    foreach ($item in $batches) { ,$item }
}

function Test-LlmWikiWorkspaceHeadRef {
    param([AllowEmptyString()][string]$HeadRef)

    return [string]::IsNullOrWhiteSpace($HeadRef) -or
        [string]::Equals($HeadRef.Trim(), 'HEAD', [StringComparison]::OrdinalIgnoreCase)
}

function Resolve-LlmWikiCommitRef {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$Ref
    )

    $result = Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @('rev-parse', '--verify', "$Ref^{commit}") -AllowedExitCode @(0, 128)
    $resolved = @($result.Lines)
    if ($result.ExitCode -ne 0 -or $resolved.Count -ne 1 -or [string]$resolved[0] -notmatch '^[a-f0-9]{40}$') {
        throw "Unable to resolve Git ref '$Ref' to a commit."
    }
    return ([string]$resolved[0]).ToLowerInvariant()
}

function ConvertTo-LlmWikiRepositoryPath {
    param([AllowEmptyString()][string]$Path)

    $normalized = ([string]$Path).TrimStart([char]0xFEFF).Replace('\', '/')
    while ($normalized.StartsWith('./')) { $normalized = $normalized.Substring(2) }
    return $normalized
}

function ConvertFrom-LlmWikiGitPathOutput {
    param([AllowEmptyString()][string]$Output)

    if ([string]::IsNullOrEmpty($Output)) { return @() }
    $paths = $Output.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)
    # Git normally emits repository-relative paths with forward slashes. Avoid
    # invoking PowerShell for every file unless some path needs normalization.
    if ($Output.Contains('\') -or $Output.Contains('./') -or $Output.Contains([char]0xFEFF)) {
        $paths = foreach ($path in $paths) {
            $normalized = ConvertTo-LlmWikiRepositoryPath $path
            if ($normalized.Length -gt 0) { $normalized }
        }
    }
    $paths | Sort-Object -Unique
}

function Split-LlmWikiGitGrepAlternatives {
    param(
        [Parameter(Mandatory)][string[]]$Alternative,
        [ValidateRange(256, 16000)][int]$MaxPatternLength = 6000
    )

    $groups = [Collections.Generic.List[string]]::new()
    $current = [Text.StringBuilder]::new()
    foreach ($value in @($Alternative | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })) {
        $separatorLength = if ($current.Length -gt 0) { 1 } else { 0 }
        if ($current.Length -gt 0 -and $current.Length + $separatorLength + $value.Length -gt $MaxPatternLength) {
            $groups.Add($current.ToString())
            $null = $current.Clear()
        }
        if ($current.Length -gt 0) { $null = $current.Append('|') }
        $null = $current.Append($value)
    }
    if ($current.Length -gt 0) { $groups.Add($current.ToString()) }
    @($groups)
}

function Invoke-LlmWikiGitPathList {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string[]]$Arguments,
        [string]$FailureMessage = 'Git path enumeration failed.',
        [int[]]$AllowedExitCode = @(0),
        [ValidateRange(1, 3600)][int]$TimeoutSeconds = 120
    )

    $startInfo = [Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = 'git'
    $startInfo.WorkingDirectory = $RepositoryRoot
    Clear-LlmWikiGitRepositoryEnvironment $startInfo
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $startInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    $gitArguments = [Collections.Generic.List[string]]::new()
    foreach ($argument in @($Arguments)) { $gitArguments.Add($argument) }
    $separatorIndex = $gitArguments.IndexOf('--')
    if ($gitArguments.Count -gt 0 -and $gitArguments[0] -eq 'grep') {
        $gitArguments.Insert(1, '-z')
    } elseif ($separatorIndex -ge 0) {
        $gitArguments.Insert($separatorIndex, '-z')
    } else {
        $gitArguments.Add('-z')
    }
    $startInfo.Arguments = (@($gitArguments | ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }) -join ' ')
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $startInfo
    try {
        if (-not $process.Start()) { throw "$FailureMessage Git did not start." }
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        Wait-LlmWikiGitProcess $process $stdoutTask $stderrTask $TimeoutSeconds
        $stdout = [string]$stdoutTask.GetAwaiter().GetResult()
        $stderr = [string]$stderrTask.GetAwaiter().GetResult()
        if ($process.ExitCode -notin $AllowedExitCode) {
            $detail = $stderr.Trim()
            throw "$FailureMessage Exit code $($process.ExitCode).$(if ($detail) { " $detail" })"
        }
        @(ConvertFrom-LlmWikiGitPathOutput $stdout)
    } finally { $process.Dispose() }
}

function Invoke-LlmWikiGitCommand {
    <#
    Runs git via Diagnostics.Process with stdout/stderr captured through .NET instead of
    PowerShell's native-command stream. Under Set-StrictMode/$ErrorActionPreference =
    'Stop' (as wiki.ps1 sets globally), the `&` call operator can promote even a harmless
    git warning (e.g. "CRLF will be replaced by LF", common with core.autocrlf=true on
    Windows) into a terminating NativeCommandError -- and that promotion has been observed
    to survive a local `2>$null` redirect in some hosts (reproduces from a fresh
    `powershell.exe -File` invocation even with `2>$null` present on the `&` call).
    Routing both streams through .NET's ReadToEndAsync never touches that machinery.
    Prefer Invoke-LlmWikiGitPathList for simple path-list output; use this for any other
    git subcommand (diff --name-status, log, rev-list, ...). Returns a single object with
    ExitCode/StandardOutput/StandardError/Lines (StandardOutput split on newlines, blank
    trailing entries removed).
    #>
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string[]]$Arguments,
        [string]$FailureMessage = 'Git command failed.',
        [int[]]$AllowedExitCode = @(0),
        [ValidateRange(1, 3600)][int]$TimeoutSeconds = 120
    )

    $startInfo = [Diagnostics.ProcessStartInfo]::new()
    $startInfo.FileName = 'git'
    $startInfo.WorkingDirectory = $RepositoryRoot
    Clear-LlmWikiGitRepositoryEnvironment $startInfo
    $startInfo.UseShellExecute = $false
    $startInfo.RedirectStandardOutput = $true
    $startInfo.RedirectStandardError = $true
    $startInfo.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $startInfo.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    $startInfo.Arguments = (@($Arguments | ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }) -join ' ')
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $startInfo
    try {
        if (-not $process.Start()) { throw "$FailureMessage Git did not start." }
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        Wait-LlmWikiGitProcess $process $stdoutTask $stderrTask $TimeoutSeconds
        $stdout = [string]$stdoutTask.GetAwaiter().GetResult()
        $stderr = [string]$stderrTask.GetAwaiter().GetResult()
        if ($process.ExitCode -notin $AllowedExitCode) {
            $detail = $stderr.Trim()
            throw "$FailureMessage Exit code $($process.ExitCode).$(if ($detail) { " $detail" })"
        }
        [pscustomobject][ordered]@{
            ExitCode = $process.ExitCode
            StandardOutput = $stdout
            StandardError = $stderr
            Lines = @($stdout -split '\r?\n' | Where-Object { $_ })
        }
    } finally { $process.Dispose() }
}
