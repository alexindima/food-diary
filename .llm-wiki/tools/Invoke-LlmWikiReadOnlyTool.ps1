[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ToolPath,
    [hashtable]$ToolArguments = @{},
    [string]$SnapshotPartition,
    [switch]$PrepareCodeGraph,
    [switch]$BackendOnlyRefresh
)

$ErrorActionPreference = 'Stop'
$readOnlyInvocationStopwatch = [Diagnostics.Stopwatch]::StartNew()

function Write-ReadOnlyTiming {
    param([Parameter(Mandatory)][string]$Stage)
    Write-Verbose ("Read-only snapshot stage={0} elapsedMs={1}" -f $Stage, [Math]::Round($readOnlyInvocationStopwatch.Elapsed.TotalMilliseconds, 2))
}

$sourceRepositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$activeSnapshotRoot = [string]$env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')

$gitEnvironmentNames = @(
    'GIT_ALTERNATE_OBJECT_DIRECTORIES'
    'GIT_COMMON_DIR'
    'GIT_CONFIG'
    'GIT_CONFIG_COUNT'
    'GIT_CONFIG_PARAMETERS'
    'GIT_DIR'
    'GIT_GRAFT_FILE'
    'GIT_IMPLICIT_WORK_TREE'
    'GIT_INDEX_FILE'
    'GIT_INTERNAL_SUPER_PREFIX'
    'GIT_NO_REPLACE_OBJECTS'
    'GIT_OBJECT_DIRECTORY'
    'GIT_PREFIX'
    'GIT_REPLACE_REF_BASE'
    'GIT_SHALLOW_FILE'
    'GIT_WORK_TREE'
)
$savedGitEnvironment = @{}
foreach ($variableName in $gitEnvironmentNames) {
    $savedGitEnvironment[$variableName] = @{
        exists = Test-Path -LiteralPath "Env:$variableName"
        value = [Environment]::GetEnvironmentVariable($variableName)
    }
}
try {
foreach ($variableName in $gitEnvironmentNames) {
    Remove-Item -LiteralPath "Env:$variableName" -ErrorAction SilentlyContinue
}

function Get-RepositoryRelativePath {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$Path
    )

    $root = [IO.Path]::GetFullPath($RepositoryRoot).TrimEnd('\', '/')
    $absolute = [IO.Path]::GetFullPath($Path)
    $prefix = $root + [IO.Path]::DirectorySeparatorChar
    if (-not $absolute.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { return $null }
    return $absolute.Substring($prefix.Length).Replace('\', '/')
}

function Get-WorkspaceOverlayPaths {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [string[]]$RelevantPath
    )

    $normalizedRelevantPaths = @($RelevantPath | Where-Object { $_ } | ForEach-Object { ([string]$_).Replace('\', '/').TrimEnd('/') } | Sort-Object -Unique)
    $pathspecs = @(if ($normalizedRelevantPaths.Count -gt 0) {
        @($normalizedRelevantPaths + @(
            '.llm-wiki', 'global.json', 'Directory.Build.props', 'Directory.Packages.props', 'FoodDiary.Analyzers',
            '.nuget/lockfiles/FoodDiary.Analyzers.packages.lock.json',
            '.nuget/lockfiles/LlmWiki.ContractReferenceExtractor.packages.lock.json',
            '.nuget/lockfiles/LlmWiki.RoslynExtractor.packages.lock.json',
            '.nuget/lockfiles/LlmWiki.SqliteReader.packages.lock.json',
            'FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs',
            'FoodDiary.Development.Mcp/Protocol/WikiContextSearchResult.cs',
            'FoodDiary.Development.Mcp/Protocol/WikiContextSearchCandidate.cs'
        ) | Sort-Object -Unique)
    } else {
        @()
    })
    $batches = @(Split-LlmWikiPositiveGitPathspecBatch -Pathspec $pathspecs)
    $paths = [Collections.Generic.List[string]]::new()
    foreach ($pathspecBatch in $batches) {
        # A rename must overlay both deletion and addition. Name-only rename
        # detection emits only the destination and leaves the old HEAD file alive.
        $trackedArguments = @('diff', '--no-renames', '--name-only', '--diff-filter=ACMRD', 'HEAD', '--') + @($pathspecBatch)
        $untrackedArguments = @('ls-files', '--others', '--exclude-standard', '--') + @($pathspecBatch)
        foreach ($path in @(Invoke-LlmWikiGitPathList -RepositoryRoot $RepositoryRoot -Arguments $trackedArguments -FailureMessage 'Unable to enumerate tracked workspace changes for the read-only snapshot.')) { $paths.Add($path) }
        foreach ($path in @(Invoke-LlmWikiGitPathList -RepositoryRoot $RepositoryRoot -Arguments $untrackedArguments -FailureMessage 'Unable to enumerate untracked workspace changes for the read-only snapshot.')) { $paths.Add($path) }
    }
    return @($paths | Where-Object { $_ } | Sort-Object -Unique)
}

function Copy-WorkspaceOverlay {
    param(
        [Parameter(Mandatory)][string]$SourceRoot,
        [Parameter(Mandatory)][string]$SnapshotRoot,
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$Path
    )

    foreach ($relativePath in @($Path | Where-Object { $_ })) {
        $sourcePath = Join-Path $SourceRoot $relativePath
        $snapshotPath = Join-Path $SnapshotRoot $relativePath
        if (Test-Path -LiteralPath $sourcePath -PathType Leaf) {
            $null = New-Item -ItemType Directory -Path (Split-Path -Parent $snapshotPath) -Force
            Copy-Item -LiteralPath $sourcePath -Destination $snapshotPath -Force
        } elseif (Test-Path -LiteralPath $snapshotPath -PathType Leaf) {
            Remove-Item -LiteralPath $snapshotPath -Force
        }
    }
}

function Test-CommonReadOnlyOverlayPath([string]$Path) {
    $candidate = $Path.Replace('\', '/').TrimEnd('/')
    return $candidate.StartsWith('.llm-wiki/', [StringComparison]::OrdinalIgnoreCase) -or
        $candidate -like '.nuget/lockfiles/LlmWiki.*.packages.lock.json' -or
        $candidate.StartsWith('FoodDiary.Analyzers/', [StringComparison]::OrdinalIgnoreCase) -or $candidate -in @(
        'global.json', 'Directory.Build.props', 'Directory.Packages.props',
        '.nuget/lockfiles/FoodDiary.Analyzers.packages.lock.json',
        'FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs',
        'FoodDiary.Development.Mcp/Protocol/WikiContextSearchResult.cs',
        'FoodDiary.Development.Mcp/Protocol/WikiContextSearchCandidate.cs'
    )
}

function Get-ReadOnlySnapshotSlotScope {
    param([string[]]$OverlayPath, [string[]]$RequestedScope)
    # HEAD plus common inputs describes the same checkout for every scope.
    # Product overlays retain separate slots; content hashes still validate reuse.
    if (@($OverlayPath | Where-Object { -not (Test-CommonReadOnlyOverlayPath $_) }).Count -eq 0) { return @() }
    return @($RequestedScope | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
}

function Select-RelevantOverlayPath {
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$WorkspacePath,
        [Parameter(Mandatory)][hashtable]$Arguments
    )

    $scopePaths = if ($Arguments.ContainsKey('ProposedPath') -and @($Arguments['ProposedPath']).Count -gt 0) {
        @($Arguments['ProposedPath'])
    } elseif ($Arguments.ContainsKey('ScopePath') -and @($Arguments['ScopePath']).Count -gt 0) {
        @($Arguments['ScopePath'])
    } elseif ($Arguments.ContainsKey('ChangedPath')) {
        @($Arguments['ChangedPath'])
    } else {
        @()
    }
    $normalizedScopes = @($scopePaths | Where-Object { $_ } | ForEach-Object { ([string]$_).Replace('\', '/').TrimEnd('/') } | Sort-Object -Unique)
    if ($normalizedScopes.Count -eq 0) { return @($WorkspacePath) }
    return @($WorkspacePath | Where-Object {
        $candidate = ([string]$_).Replace('\', '/').TrimEnd('/')
        if (Test-CommonReadOnlyOverlayPath $candidate) { return $true }
        foreach ($scope in $normalizedScopes) {
            if ($candidate -eq $scope -or
                $candidate.StartsWith("$scope/", [StringComparison]::OrdinalIgnoreCase) -or
                $scope.StartsWith("$candidate/", [StringComparison]::OrdinalIgnoreCase)) { return $true }
        }
        return $false
    })
}

function Get-ReadOnlySnapshotFingerprint {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][AllowEmptyCollection()][string[]]$OverlayPath,
        [switch]$SlotKey,
        [string]$Partition
    )

    $material = [Collections.Generic.List[string]]::new()
    $material.Add('schema=8')
    # A slot owns an exclusively locked checkout, not one commit. Content
    # readiness still includes HEAD so a revision change resets that checkout
    # while preserving its ignored compiler and graph caches.
    if (-not $SlotKey) {
        $head = (Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @('rev-parse', 'HEAD') -FailureMessage 'Unable to resolve HEAD for the isolated read-only snapshot.').Lines[0].Trim()
        $material.Add("head=$head")
        $sourceRefs = Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @(
            'for-each-ref', '--format=%(refname) %(objectname)'
        ) -FailureMessage 'Unable to capture Git history refs for the read-only snapshot.'
        foreach ($sourceRef in $sourceRefs.Lines) { $material.Add("ref=$sourceRef") }
    }
    if ($SlotKey -and -not [string]::IsNullOrWhiteSpace($Partition)) { $material.Add("partition=$Partition") }
    foreach ($relativePath in @($OverlayPath | Sort-Object -Unique)) {
        $material.Add($(if ($SlotKey) { "scope=$relativePath" } else { "$relativePath=$(Get-FileHashOrMissing (Join-Path $RepositoryRoot $relativePath))" }))
    }
    # The copied SQLite database is a disposable acceleration input. The inner
    # manager verifies and rebuilds it against this private checkout before use.
    # A concurrent rebuild of the source checkout's graph changes no source and
    # must not invalidate an otherwise consistent captured overlay.
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        return (([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($material -join "`n"))) -replace '-', '').ToLowerInvariant())
    } finally {
        $hasher.Dispose()
    }
}

function Get-FileHashOrMissing {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return '<missing>' }
    $stream = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose(); $stream.Dispose() }
}

function Get-PortableTextHashOrMissing {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return '<missing>' }
    $normalizedText = [IO.File]::ReadAllText($Path).Replace("`r`n", "`n").Replace("`r", "`n")
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($normalizedText))) -replace '-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Remove-StaleReadOnlySnapshots {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$SnapshotParent,
        [Parameter(Mandatory)][string]$CurrentFingerprint,
        [ValidateRange(2, 50)][int]$Retain = 2
    )

    $parentPrefix = [IO.Path]::GetFullPath($SnapshotParent).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $readyFiles = @(Get-ChildItem -LiteralPath $SnapshotParent -Filter '*.ready' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending)
    $retained = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $null = $retained.Add($CurrentFingerprint)
    foreach ($readyFile in $readyFiles) {
        if ($retained.Count -ge $Retain) { break }
        $null = $retained.Add([IO.Path]::GetFileNameWithoutExtension($readyFile.Name))
    }
    $snapshotDirectories = @(Get-ChildItem -LiteralPath $SnapshotParent -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^[a-f0-9]{64}$' })
    $candidateFingerprints = @(
        @($readyFiles | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_.Name) }) +
        @($snapshotDirectories | ForEach-Object Name) |
            Sort-Object -Unique
    )
    foreach ($fingerprint in $candidateFingerprints) {
        if ($fingerprint -notmatch '^[a-f0-9]{64}$' -or $retained.Contains($fingerprint)) { continue }
        $snapshotRoot = [IO.Path]::GetFullPath((Join-Path $SnapshotParent $fingerprint))
        if (-not $snapshotRoot.StartsWith($parentPrefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $readyPath = Join-Path $SnapshotParent "$fingerprint.ready"
        $lockPath = Join-Path $SnapshotParent "$fingerprint.lock"
        $pruneLock = $null
        try {
            try {
                $pruneLock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
            } catch [IO.IOException] {
                continue
            }
            $snapshotGitPath = Join-Path $snapshotRoot '.git'
            if ((Test-Path -LiteralPath $snapshotGitPath -PathType Container) -or
                -not (Test-Path -LiteralPath $snapshotGitPath)) {
                if (Test-Path -LiteralPath $snapshotRoot) {
                    Remove-Item -LiteralPath $snapshotRoot -Recurse -Force
                }
                $removeExitCode = 0
            } else {
                $previousErrorActionPreference = $ErrorActionPreference
                try {
                    $ErrorActionPreference = 'Continue'
                    $null = & git -C $RepositoryRoot worktree remove --force $snapshotRoot 2>&1
                    $removeExitCode = $LASTEXITCODE
                } finally {
                    $ErrorActionPreference = $previousErrorActionPreference
                }
                if ($removeExitCode -ne 0) {
                    $global:LASTEXITCODE = 0
                }
            }
            if ($removeExitCode -eq 0) {
                Remove-Item -LiteralPath $readyPath -Force -ErrorAction SilentlyContinue
            }
        } finally {
            if ($pruneLock) { $pruneLock.Dispose() }
            # Keep the slot's lock identity stable for concurrent waiters/pruners.
        }
    }
}

function Get-GuardState {
    param([Parameter(Mandatory)][string]$RepositoryRoot)

    $statusOutput = Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @(
        'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'
    ) -FailureMessage 'Unable to capture read-only snapshot state.'
    # NUL records preserve Unicode, spaces, and newlines. Disabling rename
    # folding gives one status record per old/new path and avoids another diff.
    $status = @($statusOutput.StandardOutput.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries) | Sort-Object)
    # Status detects newly dirty paths, but cannot detect another edit to an
    # already dirty overlay. Hash only that overlay, not every published index.
    $hashes = [Collections.Specialized.OrderedDictionary]::new([StringComparer]::Ordinal)
    foreach ($record in $status) {
        if ($record.Length -lt 4 -or $record[2] -ne ' ') { throw 'Malformed Git status record in read-only guard.' }
        $relativePath = ConvertTo-LlmWikiRepositoryPath $record.Substring(3)
        $hashes[$relativePath] = Get-FileHashOrMissing (Join-Path $RepositoryRoot $relativePath)
    }
    $head = (Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @('rev-parse', 'HEAD') -FailureMessage 'Unable to capture read-only snapshot HEAD.').StandardOutput.Trim()
    return [pscustomobject]@{ head = $head; status = $status; hashes = $hashes }
}

function Compare-GuardState {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][object]$Before,
        [Parameter(Mandatory)][object]$After
    )

    $mutated = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    if ($Before.head -cne $After.head) { $null = $mutated.Add('<HEAD>') }
    $allHashPaths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($path in @($Before.hashes.Keys) + @($After.hashes.Keys)) { $null = $allHashPaths.Add([string]$path) }
    if (($Before.status -join [char]0) -cne ($After.status -join [char]0)) {
        foreach ($relativePath in $allHashPaths) { $null = $mutated.Add($relativePath) }
    }
    foreach ($relativePath in $allHashPaths) {
        $beforeHash = if ($Before.hashes.Contains($relativePath)) { [string]$Before.hashes[$relativePath] } else { '<missing>' }
        $afterHash = if ($After.hashes.Contains($relativePath)) { [string]$After.hashes[$relativePath] } else { '<missing>' }
        if ($beforeHash -cne $afterHash) { $null = $mutated.Add([string]$relativePath) }
    }
    return @($mutated | Sort-Object)
}

function Get-PrivateSnapshotGitDirectory {
    param([Parameter(Mandatory)][string]$RepositoryRoot)

    # Git can silently discover the parent instead of a damaged or deeply
    # nested clone. Never prepare or lock that parent as a private snapshot.
    $ErrorActionPreference = 'Stop'
    $identity = Invoke-LlmWikiGitCommand -RepositoryRoot $RepositoryRoot -Arguments @(
        'rev-parse', '--show-toplevel', '--absolute-git-dir'
    ) -FailureMessage 'Unable to resolve the private read-only snapshot.'
    $comparison = if ($IsWindows) { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal }
    $root = [IO.Path]::GetFullPath($RepositoryRoot)
    $expectedGit = Join-Path $root '.git'
    if ($identity.Lines.Count -ne 2 -or
        -not [IO.Path]::GetFullPath($identity.Lines[0]).Equals($root, $comparison) -or
        -not [IO.Path]::GetFullPath($identity.Lines[1]).Equals($expectedGit, $comparison)) {
        throw "Refusing to use a different Git repository for the read-only snapshot: $root"
    }
    return $expectedGit
}

function Invoke-ToolInsideSnapshot {
    param(
        [Parameter(Mandatory)][string]$RepositoryRoot,
        [Parameter(Mandatory)][string]$GitDirectory,
        [Parameter(Mandatory)][string]$SnapshotToolPath,
        [Parameter(Mandatory)][hashtable]$Arguments
    )

    $lockDirectory = Join-Path $GitDirectory 'llm-wiki/index-transactions'
    $null = New-Item -ItemType Directory -Path $lockDirectory -Force
    $lockPath = Join-Path $lockDirectory 'update.lock'
    $readLock = $null
    try {
        try {
            $readLock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::ReadWrite)
        } catch {
            throw 'A Wiki index update is running. Wait for it to finish before starting read-only research.'
        }
        $before = Get-GuardState -RepositoryRoot $RepositoryRoot
        $toolFailure = $null
        Push-Location $RepositoryRoot
        try {
            $global:LASTEXITCODE = 0
            & $SnapshotToolPath @Arguments
            if (-not $? -or $global:LASTEXITCODE -ne 0) { throw "Read-only Wiki tool failed with exit code $global:LASTEXITCODE." }
        } catch {
            $toolFailure = $_
        } finally {
            Pop-Location
        }
        $after = Get-GuardState -RepositoryRoot $RepositoryRoot
        $mutated = @(Compare-GuardState -RepositoryRoot $RepositoryRoot -Before $before -After $after)
        if ($mutated.Count -gt 0) {
            $failureSuffix = if ($null -ne $toolFailure) { " Tool failure: $($toolFailure.Exception.Message)" } else { '' }
            throw "Read-only Wiki command modified its isolated snapshot: $($mutated -join ', '). No source files were restored or overwritten.$failureSuffix"
        }
        if ($null -ne $toolFailure) { throw $toolFailure }
    } finally {
        if ($readLock) { $readLock.Dispose() }
    }
}

if (-not [string]::IsNullOrWhiteSpace($activeSnapshotRoot)) {
    Write-ReadOnlyTiming -Stage 'inner-start'
    $repositoryRoot = [IO.Path]::GetFullPath($activeSnapshotRoot)
    $gitDirectory = Get-PrivateSnapshotGitDirectory -RepositoryRoot $repositoryRoot
    $originalRoot = if (-not [string]::IsNullOrWhiteSpace($env:LLM_WIKI_READ_ONLY_SOURCE_ROOT)) {
        [IO.Path]::GetFullPath($env:LLM_WIKI_READ_ONLY_SOURCE_ROOT)
    } else {
        $sourceRepositoryRoot
    }
    $alreadyInsideSnapshot = Get-RepositoryRelativePath -RepositoryRoot $repositoryRoot -Path $ToolPath
    $relativeToolPath = Get-RepositoryRelativePath -RepositoryRoot $originalRoot -Path $ToolPath
    $snapshotToolPath = if ($alreadyInsideSnapshot) {
        $ToolPath
    } elseif ($relativeToolPath) {
        Join-Path $repositoryRoot $relativeToolPath
    } else {
        $ToolPath
    }
    if ($PrepareCodeGraph) {
        $graphManagerPath = Join-Path $repositoryRoot '.llm-wiki/tools/Manage-LlmWikiCodeGraph.ps1'
        if (-not (Test-Path -LiteralPath $graphManagerPath -PathType Leaf)) {
            throw "Read-only snapshot is missing its code-graph manager: $graphManagerPath"
        }
        $graphReady = $false
        if (Test-Path -LiteralPath (Join-Path $repositoryRoot '.artifacts/llm-wiki/code-graph/code-graph.sqlite') -PathType Leaf) {
            try {
                $graphStatus = & $graphManagerPath -Action status -SkipRefresh -Format Json | ConvertFrom-Json
                $graphReady = [bool]$graphStatus.changeSetFresh -and [int]$graphStatus.searchDocuments -gt 0 -and
                    ($BackendOnlyRefresh -or [bool]$graphStatus.typescriptProjectionComplete)
            } catch {
                # The existing writer can recover a corrupt derived database.
                # A failed readiness probe must still reach that recovery path.
                Write-Verbose "SQLite readiness probe failed; preparing the private projection. $($_.Exception.Message)"
            }
        }
        if (-not $graphReady) {
            $graphArguments = @{ Action = 'build'; Format = 'Json' }
            if ($BackendOnlyRefresh) { $graphArguments.BackendOnlyRefresh = $true }
            $null = & $graphManagerPath @graphArguments
            if (-not $? -or ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0)) {
                throw 'Unable to refresh the SQLite compiled-index projection inside the read-only snapshot.'
            }
        }
    }
    Write-ReadOnlyTiming -Stage 'inner-before-tool'
    Invoke-ToolInsideSnapshot -RepositoryRoot $repositoryRoot -GitDirectory $gitDirectory -SnapshotToolPath $snapshotToolPath -Arguments $ToolArguments
    Write-ReadOnlyTiming -Stage 'inner-complete'
    return
}

# Each checkout owns its disposable clones on the same volume as its sources.
# This also keeps large read-only queries off the Windows system temp drive.
$snapshotParent = [IO.Path]::GetFullPath((Join-Path $sourceRepositoryRoot '.artifacts/llm-wiki/read-only-snapshots'))
$relativeToolPath = Get-RepositoryRelativePath -RepositoryRoot $sourceRepositoryRoot -Path $ToolPath
if (-not $relativeToolPath) { throw "Read-only Wiki tool must be inside the repository: $ToolPath" }
$requestedScopePaths = if ($ToolArguments.ContainsKey('ProposedPath') -and @($ToolArguments['ProposedPath']).Count -gt 0) {
    @($ToolArguments['ProposedPath'])
} elseif ($ToolArguments.ContainsKey('ScopePath') -and @($ToolArguments['ScopePath']).Count -gt 0) {
    @($ToolArguments['ScopePath'])
} elseif ($ToolArguments.ContainsKey('ChangedPath')) {
    @($ToolArguments['ChangedPath'])
} else {
    @()
}
$workspaceOverlayPaths = @(Get-WorkspaceOverlayPaths -RepositoryRoot $sourceRepositoryRoot -RelevantPath $requestedScopePaths)
$overlayPaths = @(Select-RelevantOverlayPath -WorkspacePath $workspaceOverlayPaths -Arguments $ToolArguments)
Write-ReadOnlyTiming -Stage 'outer-overlay-ready'
# Serialize reuse within one scope slot. New edits refresh its overlay,
# avoiding a full checkout per keystroke while other scopes retain concurrency.
$slotScope = @(Get-ReadOnlySnapshotSlotScope -OverlayPath $overlayPaths -RequestedScope $requestedScopePaths)
$snapshotFingerprint = Get-ReadOnlySnapshotFingerprint -RepositoryRoot $sourceRepositoryRoot -OverlayPath $slotScope -SlotKey -Partition $SnapshotPartition
Write-ReadOnlyTiming -Stage 'outer-fingerprint-ready'
$snapshotRoot = Join-Path $snapshotParent $snapshotFingerprint
$readyPath = Join-Path $snapshotParent "$snapshotFingerprint.ready"
$snapshotLockPath = Join-Path $snapshotParent "$snapshotFingerprint.lock"
$snapshotLock = $null
$waitedForSlot = $false
$removeSnapshot = $false
$snapshotCreated = $false
$snapshotRefreshed = $false
$requiredSnapshotFiles = @(
    '.llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1'
    '.llm-wiki/tools/LlmWikiGitPaths.ps1'
    '.llm-wiki/tools/Manage-LlmWikiCodeGraph.ps1'
)
$previousSnapshotRoot = $env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT
$previousSourceRoot = $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT
$previousBackendOnlyRefresh = $env:LLM_WIKI_BACKEND_ONLY_REFRESH
try {
    $null = New-Item -ItemType Directory -Path $snapshotParent -Force
    $lockDeadline = [DateTime]::UtcNow.AddMinutes(2)
    while ($null -eq $snapshotLock) {
        try {
            $snapshotLock = [IO.File]::Open($snapshotLockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        } catch [IO.IOException] {
            if ([DateTime]::UtcNow -ge $lockDeadline) { throw 'Timed out waiting for an identical read-only snapshot.' }
            $waitedForSlot = $true
            Start-Sleep -Milliseconds 100
        }
    }
    Write-ReadOnlyTiming -Stage 'outer-lock-acquired'
    # Slot identity only determines serialization. A queued query must read
    # current inputs even if the previous holder left a matching old marker.
    if ($waitedForSlot) {
        $overlayPaths = @(Select-RelevantOverlayPath -WorkspacePath @(Get-WorkspaceOverlayPaths -RepositoryRoot $sourceRepositoryRoot -RelevantPath $requestedScopePaths) -Arguments $ToolArguments)
    }
    $snapshotContentFingerprint = Get-ReadOnlySnapshotFingerprint -RepositoryRoot $sourceRepositoryRoot -OverlayPath $overlayPaths
    $snapshotIsReady = (Test-Path -LiteralPath $readyPath -PathType Leaf) -and
        (Test-Path -LiteralPath (Join-Path $snapshotRoot '.git')) -and
        ([IO.File]::ReadAllText($readyPath).Trim() -ceq $snapshotContentFingerprint)
    if ($snapshotIsReady) {
        foreach ($requiredPath in $requiredSnapshotFiles) {
            $sourceRequiredPath = Join-Path $sourceRepositoryRoot $requiredPath
            $snapshotRequiredPath = Join-Path $snapshotRoot $requiredPath
            if (-not (Test-Path -LiteralPath $snapshotRequiredPath -PathType Leaf) -or
                (Get-PortableTextHashOrMissing $snapshotRequiredPath) -cne (Get-PortableTextHashOrMissing $sourceRequiredPath)) {
                $snapshotIsReady = $false
                break
            }
        }
    }
    for ($attempt = 0; -not $snapshotIsReady; $attempt++) {
        $snapshotPrefix = [IO.Path]::GetFullPath($snapshotParent).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
        $resolvedSnapshotRoot = [IO.Path]::GetFullPath($snapshotRoot)
        if (-not $resolvedSnapshotRoot.StartsWith($snapshotPrefix, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Refusing to prepare a read-only snapshot outside its cache root: $resolvedSnapshotRoot"
        }
        Remove-Item -LiteralPath $readyPath -Force -ErrorAction SilentlyContinue
        $head = (Invoke-LlmWikiGitCommand -RepositoryRoot $sourceRepositoryRoot -Arguments @('rev-parse', 'HEAD') -FailureMessage 'Unable to resolve HEAD for the isolated read-only snapshot clone.').Lines[0].Trim()
        $previousErrorActionPreference = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            if (Test-Path -LiteralPath (Join-Path $resolvedSnapshotRoot '.git') -PathType Container) {
                $snapshotRefreshed = $true
                # Only this verified, exclusively locked private clone is reset.
                # Keep ignored compiler/graph caches; remove prior untracked overlay.
                $null = Get-PrivateSnapshotGitDirectory -RepositoryRoot $resolvedSnapshotRoot
                $cloneOutput = & git -C $resolvedSnapshotRoot --git-dir=.git --work-tree=. reset --hard --quiet $head 2>&1 | Out-String
                $cloneExitCode = $LASTEXITCODE
                if ($cloneExitCode -eq 0) {
                    $checkoutOutput = & git -C $resolvedSnapshotRoot --git-dir=.git --work-tree=. clean -fd --quiet -e .artifacts/ 2>&1 | Out-String
                    $checkoutExitCode = $LASTEXITCODE
                } else { $checkoutOutput = ''; $checkoutExitCode = -1 }
            } else {
                if (Test-Path -LiteralPath $resolvedSnapshotRoot) { Remove-Item -LiteralPath $resolvedSnapshotRoot -Recurse -Force }
                $cloneOutput = & git clone --shared --no-checkout --quiet $sourceRepositoryRoot $snapshotRoot 2>&1 | Out-String
                $cloneExitCode = $LASTEXITCODE
                if ($cloneExitCode -eq 0) {
                    $null = Get-PrivateSnapshotGitDirectory -RepositoryRoot $snapshotRoot
                    $checkoutOutput = & git -C $snapshotRoot --git-dir=.git --work-tree=. checkout --detach --quiet $head 2>&1 | Out-String
                    $checkoutExitCode = $LASTEXITCODE
                } else { $checkoutOutput = ''; $checkoutExitCode = -1 }
            }
        } finally {
            $ErrorActionPreference = $previousErrorActionPreference
        }
        if ($cloneExitCode -ne 0 -or $checkoutExitCode -ne 0) {
            throw "Unable to create isolated read-only snapshot clone.`n$($cloneOutput.Trim())`n$($checkoutOutput.Trim())"
        }
        Write-ReadOnlyTiming -Stage 'outer-checkout-ready'
        # Mirroring only this detached, private clone keeps --all history current
        # when refs change independently of HEAD, and removes deleted source refs.
        $null = Invoke-LlmWikiGitCommand -RepositoryRoot $snapshotRoot -Arguments @(
            '--git-dir=.git', '--work-tree=.', '-c', 'protocol.file.allow=always', 'fetch', '--quiet', '--prune', '--no-tags', '--no-write-fetch-head',
            '--no-auto-maintenance', $sourceRepositoryRoot, '+refs/*:refs/*'
        ) -FailureMessage 'Unable to synchronize Git history in the private read-only snapshot.'
        Write-ReadOnlyTiming -Stage 'outer-history-refs-ready'
        $snapshotCreated = $true
        Copy-WorkspaceOverlay -SourceRoot $sourceRepositoryRoot -SnapshotRoot $snapshotRoot -Path $overlayPaths
        Write-ReadOnlyTiming -Stage 'outer-overlay-copied'
        $graphRelativePath = '.artifacts/llm-wiki/code-graph/code-graph.sqlite'
        if (-not (Test-Path -LiteralPath (Join-Path $snapshotRoot $graphRelativePath)) -and
            (Test-Path -LiteralPath (Join-Path $sourceRepositoryRoot $graphRelativePath))) {
            & node (Join-Path $PSScriptRoot 'code-graph-snapshot.mjs') `
                (Join-Path $sourceRepositoryRoot $graphRelativePath) (Join-Path $snapshotRoot $graphRelativePath)
            if ($LASTEXITCODE -ne 0) { throw 'Unable to create a consistent SQLite code-graph snapshot.' }
            Copy-WorkspaceOverlay -SourceRoot $sourceRepositoryRoot -SnapshotRoot $snapshotRoot -Path @(
                '.artifacts/llm-wiki/code-graph/code-graph.fingerprint'
            )
        }
        Write-ReadOnlyTiming -Stage 'outer-graph-copied'
        $currentOverlayPaths = @(Select-RelevantOverlayPath -WorkspacePath @(Get-WorkspaceOverlayPaths -RepositoryRoot $sourceRepositoryRoot -RelevantPath $requestedScopePaths) -Arguments $ToolArguments)
        $currentFingerprint = Get-ReadOnlySnapshotFingerprint -RepositoryRoot $sourceRepositoryRoot -OverlayPath $currentOverlayPaths
        if ($currentFingerprint -cne $snapshotContentFingerprint) {
            if ($attempt -ge 1) { throw 'Workspace changed while preparing the read-only snapshot. Retry the query against the new state.' }
            # The source advanced during clone/overlay preparation. Reset only
            # the locked private clone, replay the new overlay once, and require
            # another full content and ref check before running the tool.
            $overlayPaths = $currentOverlayPaths
            $snapshotContentFingerprint = $currentFingerprint
            continue
        }
        [IO.File]::WriteAllText($readyPath, $snapshotContentFingerprint + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
        $snapshotIsReady = $true
    }
    Write-ReadOnlyTiming -Stage $(if ($snapshotRefreshed) { 'outer-overlay-refreshed' } elseif ($snapshotCreated) { 'outer-snapshot-created' } else { 'outer-snapshot-reused' })
    $snapshotToolPath = Join-Path $snapshotRoot $relativeToolPath
    if (-not (Test-Path -LiteralPath $snapshotToolPath -PathType Leaf) -or
        (Get-FileHashOrMissing $snapshotToolPath) -cne (Get-FileHashOrMissing $ToolPath)) {
        $null = New-Item -ItemType Directory -Path (Split-Path -Parent $snapshotToolPath) -Force
        Copy-Item -LiteralPath $ToolPath -Destination $snapshotToolPath -Force
    }
    $env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT = $snapshotRoot
    $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $sourceRepositoryRoot
    $env:LLM_WIKI_BACKEND_ONLY_REFRESH = if ($BackendOnlyRefresh) { '1' } else { '0' }
    try {
        & (Join-Path $snapshotRoot '.llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1') `
            -ToolPath $snapshotToolPath `
            -ToolArguments $ToolArguments `
            -PrepareCodeGraph:$PrepareCodeGraph `
            -BackendOnlyRefresh:$BackendOnlyRefresh
        Write-ReadOnlyTiming -Stage 'outer-inner-complete'
    } catch {
        if ($_.Exception.Message -like '*modified its isolated snapshot*') { $removeSnapshot = $true }
        throw
    }
} finally {
    if ($null -eq $previousSnapshotRoot) { Remove-Item Env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT -ErrorAction SilentlyContinue }
    else { $env:LLM_WIKI_READ_ONLY_SNAPSHOT_ROOT = $previousSnapshotRoot }
    if ($null -eq $previousSourceRoot) { Remove-Item Env:LLM_WIKI_READ_ONLY_SOURCE_ROOT -ErrorAction SilentlyContinue }
    else { $env:LLM_WIKI_READ_ONLY_SOURCE_ROOT = $previousSourceRoot }
    if ($null -eq $previousBackendOnlyRefresh) { Remove-Item Env:LLM_WIKI_BACKEND_ONLY_REFRESH -ErrorAction SilentlyContinue }
    else { $env:LLM_WIKI_BACKEND_ONLY_REFRESH = $previousBackendOnlyRefresh }
    try {
        # A waiting reader must not acquire this slot during poisoned-clone removal.
        if ($removeSnapshot) {
            Remove-Item -LiteralPath $readyPath -Force -ErrorAction SilentlyContinue
            if (Test-Path -LiteralPath (Join-Path $snapshotRoot '.git') -PathType Container) {
                Remove-Item -LiteralPath $snapshotRoot -Recurse -Force -ErrorAction SilentlyContinue
            } else {
                $worktreeRemoveResult = Invoke-LlmWikiGitCommand -RepositoryRoot $sourceRepositoryRoot -Arguments @('worktree', 'remove', '--force', $snapshotRoot) -AllowedExitCode @(0..128)
                if ($worktreeRemoveResult.ExitCode -ne 0) {
                    Write-Warning "Unable to remove isolated read-only snapshot: $snapshotRoot"
                }
            }
        }
    } finally { if ($snapshotLock) { $snapshotLock.Dispose() } }
    # Unlinking an unlocked file races with a waiter acquiring that same slot.
    Write-ReadOnlyTiming -Stage 'outer-before-prune'
    Remove-StaleReadOnlySnapshots -RepositoryRoot $sourceRepositoryRoot -SnapshotParent $snapshotParent -CurrentFingerprint $snapshotFingerprint
    Write-ReadOnlyTiming -Stage 'outer-complete'
}
} finally {
    foreach ($variableName in $gitEnvironmentNames) {
        $savedVariable = $savedGitEnvironment[$variableName]
        if ($savedVariable.exists) { Set-Item -LiteralPath "Env:$variableName" -Value $savedVariable.value }
        else { Remove-Item -LiteralPath "Env:$variableName" -ErrorAction SilentlyContinue }
    }
}
