[CmdletBinding()]
param(
    [switch]$Check,
    [switch]$AffectedOnly,
    [switch]$Plan,
    [switch]$DeferPossiblyConcurrentStale,
    [switch]$ReuseUnchangedChecks,
    [switch]$RequiredOnly,
    [ValidateSet('All', 'Backend', 'Frontend')]
    [string]$Area = 'All',
    [string]$BaseRef = 'HEAD',
    [string[]]$ChangedPath,
    [string]$ChangedPathFile,
    [ValidateRange(1, 8)]
    [int]$MaxConcurrency = 4,
    [ValidateRange(30, 3600)]
    [int]$ToolTimeoutSeconds = 600
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiChangeSemantics.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiProcess.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGeneratedArtifacts.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiIndexCache.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')
. (Join-Path $PSScriptRoot 'LlmWikiIndexTiming.ps1')
$toolsRoot = [System.IO.Path]::GetFullPath($PSScriptRoot)
$shellPath = [System.IO.Path]::GetFullPath((Get-Process -Id $PID).Path)
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $toolsRoot '../..'))
$pipelineCacheState = $null
$script:deferredIndexChecks = $false

function Remove-IndexTransactionDirectory([string]$Path, [string]$Root) {
    $absolute = [IO.Path]::GetFullPath($Path)
    $prefix = [IO.Path]::GetFullPath($Root).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    if (-not $absolute.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw "Unsafe index transaction cleanup path: $absolute" }
    if (Test-Path -LiteralPath $absolute) { Remove-Item -LiteralPath $absolute -Recurse -Force }
}

function Get-IndexSnapshotFiles([string]$ContentRoot) {
    @(Get-ChildItem -LiteralPath $ContentRoot -Recurse -Force | ForEach-Object {
        if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Index snapshots cannot contain filesystem links.' }
        if (-not $_.PSIsContainer) {
            [pscustomobject][ordered]@{
                path = $_.FullName.Substring($ContentRoot.Length).TrimStart('\', '/').Replace('\', '/')
                sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            }
        }
    } | Sort-Object { Get-LlmWikiOrdinalSortKey $_.path })
}

function Test-IndexSnapshot([string]$SnapshotRoot, [string]$ManifestHash) {
    try {
        $manifestPath = Join-Path $SnapshotRoot 'manifest.json'
        if ($ManifestHash -and (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ManifestHash) { return $false }
        $manifest = [IO.File]::ReadAllText($manifestPath) | ConvertFrom-Json
        if ($manifest.schemaVersion -ne 1) { return $false }
        $actual = @(Get-IndexSnapshotFiles (Join-Path $SnapshotRoot 'content'))
        $expected = @($manifest.files)
        if ($actual.Count -ne $expected.Count) { return $false }
        for ($index = 0; $index -lt $actual.Count; $index++) {
            if ([string]$actual[$index].path -cne [string]$expected[$index].path -or [string]$actual[$index].sha256 -cne [string]$expected[$index].sha256) { return $false }
        }
        return $true
    } catch { return $false }
}

function New-IndexSnapshot([string]$SourceRoot, [string]$SnapshotRoot) {
    $SnapshotRoot = [IO.Path]::GetFullPath($SnapshotRoot)
    $parent = Split-Path -Parent $SnapshotRoot
    $pending = "$SnapshotRoot.pending-$([guid]::NewGuid().ToString('N'))"
    if (Test-Path -LiteralPath $SnapshotRoot) { throw "Index snapshot already exists: $SnapshotRoot" }
    try {
        $contentRoot = Join-Path $pending 'content'
        $null = New-Item -ItemType Directory -Path $contentRoot -Force
        # Establish the source digest before copying, then verify the copy and
        # recheck the source. A partial copy is never a published snapshot.
        $files = @(Get-IndexSnapshotFiles $SourceRoot)
        foreach ($item in @(Get-ChildItem -LiteralPath $SourceRoot -Force)) {
            Copy-Item -LiteralPath $item.FullName -Destination $contentRoot -Recurse -Force
        }
        $manifestPath = Join-Path $pending 'manifest.json'
        [IO.File]::WriteAllText($manifestPath, (([ordered]@{ schemaVersion = 1; files = $files } | ConvertTo-Json -Depth 8) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
        $manifestHash = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $sourceAfter = @(Get-IndexSnapshotFiles $SourceRoot) | ConvertTo-Json -Depth 8 -Compress
        $sourceBefore = $files | ConvertTo-Json -Depth 8 -Compress
        if ($sourceAfter -cne $sourceBefore -or -not (Test-IndexSnapshot $pending $manifestHash)) { throw 'Index snapshot contents changed or the copy is incomplete.' }
        Move-Item -LiteralPath $pending -Destination $SnapshotRoot
        return [pscustomobject]@{ path = $SnapshotRoot; manifestHash = $manifestHash }
    } finally { Remove-IndexTransactionDirectory $pending $parent }
}

function Restore-IndexSnapshot([string]$SnapshotRoot, [string]$ManifestHash, [string]$GeneratedRoot, [string]$TransactionRoot) {
    if (-not (Test-IndexSnapshot $SnapshotRoot $ManifestHash)) { throw "Index recovery snapshot is incomplete or corrupt: $SnapshotRoot" }
    # A linked worktree's Git directory can be on another volume. Stage next
    # to repository artifacts so publication remains a directory rename.
    $checkoutRoot = Split-Path -Parent (Split-Path -Parent $GeneratedRoot)
    $restoreRoot = Join-Path $checkoutRoot '.artifacts/llm-wiki/index-restores'
    $null = New-Item -ItemType Directory -Path $restoreRoot -Force
    $replacement = Join-Path $restoreRoot ('restore-' + [guid]::NewGuid().ToString('N'))
    $displaced = Join-Path $restoreRoot ('displaced-' + [guid]::NewGuid().ToString('N'))
    $restored = $false
    try {
        # Prepare and verify the replacement before moving the current tree.
        $copy = New-IndexSnapshot (Join-Path $SnapshotRoot 'content') $replacement
        Copy-Item -LiteralPath (Join-Path $SnapshotRoot 'manifest.json') -Destination (Join-Path $copy.path 'manifest.json') -Force
        if (-not (Test-IndexSnapshot $copy.path $ManifestHash)) { throw 'Index recovery input changed while preparing the replacement.' }
        $hadGenerated = Test-Path -LiteralPath $GeneratedRoot -PathType Container
        if ($hadGenerated) { Move-Item -LiteralPath $GeneratedRoot -Destination $displaced }
        try {
            Move-Item -LiteralPath (Join-Path $copy.path 'content') -Destination $GeneratedRoot
            $restored = $true
        } catch {
            if ($hadGenerated) { Move-Item -LiteralPath $displaced -Destination $GeneratedRoot }
            throw
        }
    } finally {
        Remove-IndexTransactionDirectory $replacement $restoreRoot
        if ($restored) { Remove-IndexTransactionDirectory $displaced $restoreRoot }
    }
}

function Get-IndexRecoverySnapshot([object]$State, [string]$TransactionRoot) {
    if ([int]$State.schemaVersion -eq 3) {
        foreach ($entry in @(
            @{ name = [string]$State.checkpointSnapshot; hash = [string]$State.checkpointManifestHash }
            @{ name = 'backup'; hash = [string]$State.backupManifestHash }
        )) {
            if ($entry.name -notmatch '^(?:backup|checkpoints/[a-f0-9]{32})$' -or $entry.hash -notmatch '^[a-f0-9]{64}$') { continue }
            $path = Join-Path $TransactionRoot $entry.name
            if (Test-IndexSnapshot $path $entry.hash) { return [pscustomobject]@{ path = $path; manifestHash = $entry.hash } }
        }
        throw 'No complete verified index snapshot is available; transaction retained for diagnosis.'
    }
    # Legacy state published in-progress only after its original backup was
    # complete. Its replace-in-place checkpoint has no completion proof.
    $legacy = Join-Path $TransactionRoot 'generated'
    if (-not (Test-Path -LiteralPath $legacy -PathType Container)) { throw 'Legacy index backup is missing; transaction retained for diagnosis.' }
    Write-Warning 'Recovering legacy index transaction from its original backup; unverified legacy checkpoint is ignored.'
    return New-IndexSnapshot $legacy (Join-Path $TransactionRoot ('legacy-' + [guid]::NewGuid().ToString('N')))
}

function Restore-OrphanedIndexTransaction([string]$TransactionStateRoot, [string]$GeneratedRoot) {
    if (-not (Test-Path -LiteralPath $TransactionStateRoot -PathType Container)) { return }
    foreach ($orphan in @(Get-ChildItem -LiteralPath $TransactionStateRoot -Directory -ErrorAction SilentlyContinue)) {
        $statePath = Join-Path $orphan.FullName 'state.json'
        $isStale = [DateTime]::UtcNow - $orphan.LastWriteTimeUtc -gt [TimeSpan]::FromMinutes(10)
        if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) {
            if ($isStale -and $orphan.Name -match '^[0-9a-fA-F]{32}$') {
                Write-Warning "Removing incomplete markerless LLM Wiki index transaction $($orphan.Name)."
                Remove-IndexTransactionDirectory $orphan.FullName $TransactionStateRoot
            }
            continue
        }
        try { $state = [IO.File]::ReadAllText($statePath) | ConvertFrom-Json }
        catch {
            throw "Unreadable index transaction state retained for diagnosis: $statePath"
        }
        $ownerAlive = $false
        try {
            $owner = Get-Process -Id ([int]$state.ownerPid) -ErrorAction Stop
            $ownerAlive = $null -ne $owner
            if ([int]$state.schemaVersion -eq 3) { $ownerAlive = $ownerAlive -and $owner.StartTime.ToUniversalTime().Ticks -eq [long]$state.ownerStartTicks }
        } catch { $ownerAlive = $false }
        if ($ownerAlive) { continue }
        if ([string]$state.status -eq 'initializing') {
            Write-Warning "Removing incomplete LLM Wiki index transaction $($orphan.Name) before its rollback snapshot was ready."
            Remove-IndexTransactionDirectory $orphan.FullName $TransactionStateRoot
            continue
        }
        if ([string]$state.status -ne 'in-progress') {
            if ([string]$state.status -ne 'committed') { throw "Unknown index transaction state retained for diagnosis: $statePath" }
            Remove-IndexTransactionDirectory $orphan.FullName $TransactionStateRoot
            continue
        }
        $snapshot = Get-IndexRecoverySnapshot $state $orphan.FullName
        Write-Warning "Recovering interrupted LLM Wiki index transaction $($orphan.Name) from a verified snapshot of the last completed stage or original backup."
        Restore-IndexSnapshot $snapshot.path $snapshot.manifestHash $GeneratedRoot $orphan.FullName
        Remove-IndexTransactionDirectory $orphan.FullName $TransactionStateRoot
    }
}

function Write-IndexTransactionState([string]$TransactionRoot, [Collections.IDictionary]$State) {
    $statePath = Join-Path $TransactionRoot 'state.json'
    $temporaryPath = "$statePath.$([guid]::NewGuid().ToString('N')).tmp"
    try {
        [IO.File]::WriteAllText(
            $temporaryPath,
            (($State | ConvertTo-Json) + [Environment]::NewLine),
            [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($statePath)) { [IO.File]::Replace($temporaryPath, $statePath, [NullString]::Value) } else { [IO.File]::Move($temporaryPath, $statePath) }
    } finally {
        Remove-Item -LiteralPath $temporaryPath -Force -ErrorAction SilentlyContinue
    }
}

function Get-StringSha256([string]$Value) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value))) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Get-PipelineCacheState([string[]]$ToolNames) {
    $repositoryInputs = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard') -FailureMessage 'Unable to enumerate pipeline cache inputs.')
    $repositoryInputs = @($repositoryInputs | Where-Object {
        $_ -notmatch '^\.llm-wiki/(?:generated|reviews)/' -and
        $_ -notmatch '^\.artifacts/' -and
        $_ -notmatch '(?:^|/)(?:node_modules|bin|obj|dist|coverage|TestResults)/'
    })
    $generatedOutputs = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--cached', '--others', '--exclude-standard', '--', '.llm-wiki/generated/**') -FailureMessage 'Unable to enumerate pipeline cache outputs.')
    $toolSet = @($ToolNames | Sort-Object -Unique) -join '|'
    $toolSetHash = (Get-StringSha256 $toolSet).Substring(0, 16)
    $gitDirectory = (Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @('rev-parse', '--absolute-git-dir') -FailureMessage 'Unable to resolve Git directory for pipeline cache receipts.').Lines[0].Trim()
    $runtime = "$($PSVersionTable.PSVersion)|$($PSVersionTable.PSEdition)|$([Environment]::Version)|$([Environment]::OSVersion)|$([Globalization.CultureInfo]::CurrentCulture.Name)|$([Text.Encoding]::Default.CodePage)"
    Push-Location $repositoryRoot
    try {
        foreach ($name in @('node','dotnet')) {
            $command = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            $version = '<missing>'
            if ($null -ne $command) {
                $version = @(& $command.Source --version) -join "`n"
                if ($LASTEXITCODE -ne 0) { throw "Unable to resolve $name version for pipeline reuse." }
            }
            $runtime += "|${name}=$version"
        }
    } finally { Pop-Location }
    return [pscustomobject]@{
        receiptPath = Join-Path $gitDirectory "llm-wiki/index-cache/pipeline-$toolSetHash.json"
        inputFingerprint = Get-LlmWikiIndexInputFingerprint $repositoryRoot $repositoryInputs
        outputFingerprint = Get-LlmWikiIndexInputFingerprint $repositoryRoot $generatedOutputs
        toolSet = $toolSet
        runtimeFingerprint = Get-StringSha256 $runtime
    }
}

function Test-PipelineCacheReceipt([object]$State) {
    if (-not (Test-Path -LiteralPath $State.receiptPath -PathType Leaf)) { return $false }
    try {
        $receipt = Get-Content -LiteralPath $State.receiptPath -Raw | ConvertFrom-Json
        return [int]$receipt.schemaVersion -eq 2 -and
            [string]$receipt.toolSet -ceq [string]$State.toolSet -and
            [string]$receipt.runtimeFingerprint -ceq [string]$State.runtimeFingerprint -and
            [string]$receipt.inputFingerprint -ceq [string]$State.inputFingerprint -and
            [string]$receipt.outputFingerprint -ceq [string]$State.outputFingerprint
    } catch {
        Write-Verbose "Ignoring invalid affected pipeline receipt: $($_.Exception.Message)"
        return $false
    }
}

function Write-PipelineCacheReceipt([object]$State) {
    $null = New-Item -ItemType Directory -Path (Split-Path -Parent $State.receiptPath) -Force
    $receipt = [ordered]@{
        schemaVersion = 2
        recordedAtUtc = [DateTime]::UtcNow.ToString('o')
        toolSet = [string]$State.toolSet
        runtimeFingerprint = [string]$State.runtimeFingerprint
        inputFingerprint = [string]$State.inputFingerprint
        outputFingerprint = [string]$State.outputFingerprint
    }
    [IO.File]::WriteAllText(
        $State.receiptPath,
        (($receipt | ConvertTo-Json -Depth 4) + [Environment]::NewLine),
        [Text.UTF8Encoding]::new($false))
}

function Enter-IndexUpdateLock([string]$LockPath) {
    $timeoutMs = 300000
    if (-not [string]::IsNullOrWhiteSpace($env:LLM_WIKI_INDEX_LOCK_TIMEOUT_MS)) {
        $timeoutMs = [int]$env:LLM_WIKI_INDEX_LOCK_TIMEOUT_MS
    }
    if ($timeoutMs -lt 1) { throw 'LLM_WIKI_INDEX_LOCK_TIMEOUT_MS must be a positive integer.' }

    $stopwatch = [Diagnostics.Stopwatch]::StartNew()
    $waitingReported = $false
    while ($true) {
        try {
            $handle = [IO.File]::Open($LockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
            $stopwatch.Stop()
            return [pscustomobject]@{
                handle = $handle
                waited = $waitingReported
                waitDurationSeconds = $stopwatch.Elapsed.TotalSeconds
            }
        } catch [IO.IOException] {
            if ($stopwatch.ElapsedMilliseconds -ge $timeoutMs) {
                throw "Timed out after ${timeoutMs}ms waiting for another LLM Wiki index update: $LockPath"
            }
            if (-not $waitingReported) {
                Write-Host 'Another LLM Wiki index update is running; waiting to reuse its result when inputs match.'
                $waitingReported = $true
            }
            Start-Sleep -Milliseconds 100
        }
    }
}

function Get-WorkspaceChangedPaths {
    $paths = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('diff', '--name-only', '--diff-filter=ACMRD', 'HEAD', '--') -FailureMessage 'Unable to collect workspace changes for stale-index diagnostics.')
    $paths += @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--others', '--exclude-standard') -FailureMessage 'Unable to collect untracked paths for stale-index diagnostics.')
    return @($paths | ForEach-Object { $_.Replace('\', '/') } | Sort-Object -Unique)
}

if (-not [string]::IsNullOrWhiteSpace($ChangedPathFile)) {
    $absoluteChangedPathFile = [IO.Path]::GetFullPath($(if ([IO.Path]::IsPathRooted($ChangedPathFile)) { $ChangedPathFile } else { Join-Path $repositoryRoot $ChangedPathFile }))
    $artifactsRoot = [IO.Path]::GetFullPath((Join-Path $repositoryRoot '.artifacts/llm-wiki'))
    if (-not $absoluteChangedPathFile.StartsWith($artifactsRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'ChangedPathFile must resolve under .artifacts/llm-wiki.'
    }
    if (-not (Test-Path -LiteralPath $absoluteChangedPathFile -PathType Leaf)) { throw "ChangedPathFile does not exist: $ChangedPathFile" }
    $ChangedPath = @([IO.File]::ReadAllLines($absoluteChangedPathFile) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
}

if ($AffectedOnly -and
    -not $PSBoundParameters.ContainsKey('ChangedPath') -and
    -not $PSBoundParameters.ContainsKey('ChangedPathFile')) {
    $ChangedPath = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('diff', '--name-only', '--diff-filter=ACMRD', $BaseRef, '--') -FailureMessage "Unable to collect changed paths from '$BaseRef'.")
    if ($BaseRef -eq 'HEAD') {
        $ChangedPath += @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--others', '--exclude-standard') -FailureMessage 'Unable to collect untracked paths.')
    }
}

$selectedTools = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$allIndexTools = @(
    'Build-LlmWikiCatalog.ps1', 'Build-LlmWikiSymbolIndex.ps1', 'Build-LlmWikiFrontendIndex.ps1',
    'Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiDomainDataIndex.ps1',
    'Build-LlmWikiConfigurationIndex.ps1', 'Build-LlmWikiRuntimeTopology.ps1',
    'Build-LlmWikiSensitiveDataIndex.ps1', 'Build-LlmWikiBackendContractIndex.ps1',
    'Build-LlmWikiQualityIndex.ps1', 'Build-LlmWikiModulePages.ps1',
    'Build-LlmWikiArchitectureHealthIndex.ps1'
)
$analyticalIndexTools = @(
    'Build-LlmWikiQualityIndex.ps1',
    'Build-LlmWikiModulePages.ps1',
    'Build-LlmWikiArchitectureHealthIndex.ps1'
)
function Add-IndexTool([string]$Name) {
    $null = $selectedTools.Add($Name)
}
function Add-IndexToolWithDependents([string]$Name) {
    Add-IndexTool $Name
    switch ($Name) {
        'Build-LlmWikiCatalog.ps1' {
            Add-IndexTool 'Build-LlmWikiModulePages.ps1'
            Add-IndexTool 'Build-LlmWikiArchitectureHealthIndex.ps1'
        }
        'Build-LlmWikiSymbolIndex.ps1' {
            Add-IndexTool 'Build-LlmWikiBackendContractIndex.ps1'
            Add-IndexTool 'Build-LlmWikiQualityIndex.ps1'
            Add-IndexTool 'Build-LlmWikiArchitectureHealthIndex.ps1'
        }
        { $_ -in @('Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiBackendContractIndex.ps1', 'Build-LlmWikiQualityIndex.ps1') } {
            Add-IndexTool 'Build-LlmWikiArchitectureHealthIndex.ps1'
        }
    }
}
if ($AffectedOnly) {
    $normalizedChangedPaths = @(
        $ChangedPath |
            Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
            ForEach-Object { $_ -split '[\r\n;]+' } |
            ForEach-Object { $_.Replace('\', '/') } |
            Where-Object { -not (Test-LlmWikiBookkeepingPath $_) } |
            Sort-Object -Unique
    )
    if ($normalizedChangedPaths.Count -eq 0) {
        Write-Host 'LLM Wiki affected index pipeline: no changed paths; nothing to do.'
        exit 0
    }
    $requiresAllIndexes = @($normalizedChangedPaths | Where-Object {
        $_ -match '^Directory\.|\.slnx?$|^\.llm-wiki/tools/LlmWikiJson\.ps1$'
    }).Count -gt 0
    if ($requiresAllIndexes) {
        foreach ($tool in $allIndexTools) { Add-IndexTool $tool }
    } else {
        foreach ($wikiToolPath in @($normalizedChangedPaths | Where-Object { $_ -match '^\.llm-wiki/tools/Build-LlmWiki[^/]+\.ps1$' })) {
            $builderName = Split-Path -Leaf $wikiToolPath
            if ($builderName -in $allIndexTools) {
                Add-IndexToolWithDependents $builderName
            } else {
                foreach ($tool in $allIndexTools) { Add-IndexTool $tool }
            }
        }

        # Quality indexing measures Wiki tools and their direct regression-test
        # references. Any non-builder PowerShell tool/test edit can therefore
        # change quality and its architecture-health downstream projection.
        if (@($normalizedChangedPaths | Where-Object {
            $_ -match '^\.llm-wiki/tools/[^/]+\.ps1$' -and
            $_ -notmatch '^\.llm-wiki/tools/Build-LlmWiki[^/]+\.ps1$'
        }).Count -gt 0) {
            Add-IndexToolWithDependents 'Build-LlmWikiQualityIndex.ps1'
        }

        if (@($normalizedChangedPaths | Where-Object {
            $_ -match '^\.llm-wiki/tools/(?:Invoke-LlmWikiContractReferenceExtractor\.ps1|contract-reference-extractor/)'
        }).Count -gt 0) {
            Add-IndexToolWithDependents 'Build-LlmWikiBackendContractIndex.ps1'
        }

        if ('.llm-wiki/tools/LlmWikiSourceInventory.ps1' -in $normalizedChangedPaths) {
            Add-IndexTool 'Build-LlmWikiDomainDataIndex.ps1'
            Add-IndexTool 'Build-LlmWikiRuntimeTopology.ps1'
            Add-IndexTool 'Build-LlmWikiSensitiveDataIndex.ps1'
        }
        if (@($normalizedChangedPaths | Where-Object { $_ -in @('.llm-wiki/tools/LlmWikiRuntimeTopologyFingerprint.ps1', '.llm-wiki/tools/LlmWikiRuntimeTopologyScanner.cs') }).Count -gt 0) {
            Add-IndexTool 'Build-LlmWikiRuntimeTopology.ps1'
        }

        if ('.llm-wiki/tools/LlmWikiSourceMatching.cs' -in $normalizedChangedPaths) {
            Add-IndexToolWithDependents 'Build-LlmWikiQualityIndex.ps1'
            Add-IndexTool 'Build-LlmWikiModulePages.ps1'
        }
        if ('FoodDiary.Web.Client/angular.json' -in $normalizedChangedPaths) {
            Add-IndexToolWithDependents 'Build-LlmWikiCatalog.ps1'
        }
        $frontendPaths = @($normalizedChangedPaths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/' })
        if (@($normalizedChangedPaths | Where-Object { $_ -match '^docs/.+\.md$|(^|/)AGENTS\.md$' }).Count -gt 0) {
            Add-IndexToolWithDependents 'Build-LlmWikiCatalog.ps1'
        }
        $csharpPaths = @($normalizedChangedPaths | Where-Object { $_ -match '\.cs$' -and $_ -notmatch '^\.llm-wiki/tools/' })
        $csharpTestPaths = @($csharpPaths | Where-Object {
            $_ -match '(?i)(^|/)(tests?|__tests__)/' -or $_ -match '(?i)\.Tests?/' -or $_ -match '(?i)(?:^|/)[^/]*(?:Tests?|Specs?)\.cs$'
        })
        $productionCSharpPaths = @($csharpPaths | Where-Object { $_ -notin $csharpTestPaths })
        $hasCSharpProjectChange = @($normalizedChangedPaths | Where-Object {
            $_ -match '\.csproj$' -and $_ -notmatch '^\.llm-wiki/tools/'
        }).Count -gt 0
        $frontendTests = @($frontendPaths | Where-Object { $_ -match '(?:^|/)\w[^/]*\.(?:spec|test)\.ts$' })
        $frontendSources = @($frontendPaths | Where-Object { $_ -match '\.ts$' -and $_ -notmatch '(?:^|/)\w[^/]*\.(?:spec|test)\.ts$' })
        $frontendTemplates = @($frontendPaths | Where-Object { $_ -match '\.html$' })
        $frontendLocalization = @($frontendPaths | Where-Object {
            $_ -match '^FoodDiary\.Web\.Client/assets/i18n/(?:en|ru)/[^/]+\.json$'
        })
        $productionChangedPaths = @($normalizedChangedPaths | Where-Object { $_ -notin $csharpTestPaths -and $_ -notin $frontendTests })

        if ($frontendTests.Count -gt 0) {
            Add-IndexTool 'Build-LlmWikiFrontendIndex.ps1'
            Add-IndexToolWithDependents 'Build-LlmWikiFrontendContractIndex.ps1'
            Add-IndexTool 'Build-LlmWikiQualityIndex.ps1'
        }
        if ($frontendSources.Count -gt 0) {
            Add-IndexTool 'Build-LlmWikiFrontendIndex.ps1'
            Add-IndexToolWithDependents 'Build-LlmWikiFrontendContractIndex.ps1'
            Add-IndexTool 'Build-LlmWikiQualityIndex.ps1'
        }
        if ($frontendLocalization.Count -gt 0) {
            Add-IndexTool 'Build-LlmWikiFrontendIndex.ps1'
        }
        foreach ($templatePath in $frontendTemplates) {
            $templateDiff = Get-LlmWikiPathDiff -RepositoryRoot $repositoryRoot -Path $templatePath
            if (-not (Test-LlmWikiPresentationOnlyTemplateDiff -DiffText $templateDiff)) {
                Add-IndexToolWithDependents 'Build-LlmWikiFrontendContractIndex.ps1'
            }
        }
        if ($csharpTestPaths.Count -gt 0) {
            # Test consumers and their reference counts are part of the contract projection.
            Add-IndexToolWithDependents 'Build-LlmWikiBackendContractIndex.ps1'
            Add-IndexToolWithDependents 'Build-LlmWikiQualityIndex.ps1'
            if (@($csharpTestPaths | Where-Object { $_ -match '(^|/)tests/' }).Count) {
                Add-IndexTool 'Build-LlmWikiModulePages.ps1'
            }
        }
        if ($productionCSharpPaths.Count -gt 0 -or $hasCSharpProjectChange) {
            Add-IndexToolWithDependents 'Build-LlmWikiCatalog.ps1'
            Add-IndexToolWithDependents 'Build-LlmWikiSymbolIndex.ps1'
            # Runtime topology fingerprints every production C# source path and
            # content, so even a namespace-only move can invalidate the index.
            Add-IndexTool 'Build-LlmWikiRuntimeTopology.ps1'
            Add-IndexTool 'Build-LlmWikiSensitiveDataIndex.ps1'
        }
        if (@($normalizedChangedPaths | Where-Object { $_ -in @(
            'docs/architecture/module-dependencies.json',
            'docs/architecture/backend-modules.json',
            'docs/backend/BACKEND_MODULE_OWNERSHIP.md'
        ) }).Count -gt 0) {
            Add-IndexToolWithDependents 'Build-LlmWikiCatalog.ps1'
            Add-IndexTool 'Build-LlmWikiModulePages.ps1'
            Add-IndexTool 'Build-LlmWikiArchitectureHealthIndex.ps1'
        }
        if (@($productionChangedPaths | Where-Object {
            $_ -match 'Domain/|Persistence/|Migrations?/|DbContext|Configuration\.cs$'
        }).Count -gt 0) { Add-IndexTool 'Build-LlmWikiDomainDataIndex.ps1' }
        # An options class can be added to or removed from a file of any name.
        if ($productionCSharpPaths.Count -gt 0 -or @($productionChangedPaths | Where-Object {
            $_ -match 'appsettings|\.env|docker-compose|\.github/workflows/'
        }).Count -gt 0) { Add-IndexTool 'Build-LlmWikiConfigurationIndex.ps1' }
        if (@($productionChangedPaths | Where-Object {
            $_ -match 'HostedService|Recurring|Webhook|Integrations/|JobManager/|docker-compose'
        }).Count -gt 0) { Add-IndexTool 'Build-LlmWikiRuntimeTopology.ps1' }
    }
    Write-Host "LLM Wiki affected index pipeline: $($normalizedChangedPaths.Count) changed path(s), $($selectedTools.Count) selected tool(s)."
    if ($RequiredOnly) {
        foreach ($analyticalTool in $analyticalIndexTools) { $null = $selectedTools.Remove($analyticalTool) }
        Write-Host "LLM Wiki required-index mode: deferred analytical indexes to the publication/CI gate; $($selectedTools.Count) required tool(s) remain."
    }
    if ($Plan) {
        Write-Output "Affected path count: $($normalizedChangedPaths.Count)"
        Write-Output "Affected index tools: $(@($selectedTools | Sort-Object) -join ', ')"
        exit 0
    }
}

$selectedToolNames = if ($AffectedOnly) { @($selectedTools | Sort-Object) } else { @($allIndexTools | Sort-Object) }
$coldCostSeconds = @{
    'Build-LlmWikiQualityIndex.ps1' = 30
    'Build-LlmWikiBackendContractIndex.ps1' = 30
    'Build-LlmWikiFrontendContractIndex.ps1' = 30
    'Build-LlmWikiCatalog.ps1' = 15
    'Build-LlmWikiSymbolIndex.ps1' = 15
    'Build-LlmWikiModulePages.ps1' = 15
    'Build-LlmWikiArchitectureHealthIndex.ps1' = 10
}
if ($Area -eq 'Backend') {
    $selectedToolNames = @($selectedToolNames | Where-Object { $_ -notin @(
        'Build-LlmWikiFrontendIndex.ps1', 'Build-LlmWikiFrontendContractIndex.ps1',
        'Build-LlmWikiQualityIndex.ps1', 'Build-LlmWikiArchitectureHealthIndex.ps1'
    ) })
    Write-Host "LLM Wiki verification area: Backend ($($selectedToolNames.Count) generator(s)); frontend freshness is intentionally not evaluated."
} elseif ($Area -eq 'Frontend') {
    $selectedToolNames = @($selectedToolNames | Where-Object { $_ -in @(
        'Build-LlmWikiFrontendIndex.ps1', 'Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiQualityIndex.ps1'
    ) })
    Write-Host "LLM Wiki verification area: Frontend ($($selectedToolNames.Count) generator(s)); backend freshness is intentionally not evaluated."
}
$derivedIndexTools = @('Build-LlmWikiBackendContractIndex.ps1', 'Build-LlmWikiQualityIndex.ps1')
if ($Check) { $derivedIndexTools += 'Build-LlmWikiModulePages.ps1' }
$stages = @(
    [pscustomobject]@{
        name = 'source indexes'
        tools = @(
            'Build-LlmWikiCatalog.ps1', 'Build-LlmWikiSymbolIndex.ps1', 'Build-LlmWikiFrontendIndex.ps1',
            'Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiDomainDataIndex.ps1',
            'Build-LlmWikiConfigurationIndex.ps1', 'Build-LlmWikiRuntimeTopology.ps1',
            'Build-LlmWikiSensitiveDataIndex.ps1'
        )
    }
    [pscustomobject]@{
        name = 'derived indexes'
        tools = $derivedIndexTools
    }
    # Module pages read the quality and contract outputs. Finish their writers
    # before starting page readers: Windows cannot truncate a memory-mapped file.
    # Check mode only reads those files and retains its original parallelism.
)
if (-not $Check) { $stages += [pscustomobject]@{ name = 'module pages'; tools = @('Build-LlmWikiModulePages.ps1') } }
$stages += [pscustomobject]@{ name = 'architecture health'; tools = @('Build-LlmWikiArchitectureHealthIndex.ps1') }
$timingMode = if ($Check) { 'check' } else { 'update' }
$timingStats = @(Get-LlmWikiIndexTimingStats -RepositoryRoot $repositoryRoot -Mode $timingMode)
$timingByTool = @{}
foreach ($stat in $timingStats) { $timingByTool[[string]$stat.tool] = $stat }
$forecastStageSeconds = [Collections.Generic.List[double]]::new()
$forecastSamples = [Collections.Generic.List[int]]::new()
foreach ($stage in $stages) {
    $stageTools = @($stage.tools | Where-Object { $_ -in $selectedToolNames })
    $workerLoads = [double[]]::new($MaxConcurrency)
    foreach ($tool in $stageTools) {
        $duration = if ($timingByTool.ContainsKey($tool)) {
            $forecastSamples.Add([int]$timingByTool[$tool].sampleCount)
            [double]$timingByTool[$tool].medianSeconds
        } elseif ($coldCostSeconds.ContainsKey($tool)) { [double]$coldCostSeconds[$tool] } else { 5.0 }
        $workerIndex = 0
        for ($index = 1; $index -lt $workerLoads.Count; $index++) {
            if ($workerLoads[$index] -lt $workerLoads[$workerIndex]) { $workerIndex = $index }
        }
        $workerLoads[$workerIndex] += $duration
    }
    if ($stageTools.Count -gt 0) { $forecastStageSeconds.Add([double](($workerLoads | Measure-Object -Maximum).Maximum)) }
}
$estimatedColdSeconds = [Math]::Round([double](($forecastStageSeconds | Measure-Object -Sum).Sum))
$sampledToolCount = @($selectedToolNames | Where-Object { $timingByTool.ContainsKey($_) }).Count
$rangeLow = [Math]::Max(0, [Math]::Floor($estimatedColdSeconds * 0.85))
$rangeHigh = [Math]::Ceiling($estimatedColdSeconds * 1.15)
$sampleLabel = if ($sampledToolCount -eq 0) { 'static cold estimates' } else { "last up to 5 local runs for $sampledToolCount/$(@($selectedToolNames).Count) generators" }
Write-Host "LLM Wiki index forecast: ${rangeLow}-${rangeHigh}s for $(@($selectedToolNames).Count) generator(s), based on $sampleLabel."
if ($sampledToolCount -gt 0) {
    $slowest = @($selectedToolNames | Where-Object { $timingByTool.ContainsKey($_) } | Sort-Object { -[double]$timingByTool[$_].medianSeconds } | Select-Object -First 1)
    if ($slowest.Count -gt 0) { Write-Host "Slowest local median: $($slowest[0]) ~$($timingByTool[$slowest[0]].medianSeconds)s ($($timingByTool[$slowest[0]].sampleCount) sample(s))." }
}
if (-not $RequiredOnly -and 'Build-LlmWikiQualityIndex.ps1' -in $selectedToolNames) {
    Write-Host 'Iteration hint: use update -AffectedOnly -ContractIndexesOnly while editing; run the full affected update once before handoff.'
}
$pipelineCacheState = $null
if ($Check -and $ReuseUnchangedChecks -and @($selectedToolNames).Count -gt 0) {
    $pipelineCacheState = Get-PipelineCacheState $selectedToolNames
    if ($Check -and (Test-PipelineCacheReceipt $pipelineCacheState)) {
        # Update receipts prove unchanged bytes, including indexes with drift.
        # Retain the architecture generator's check contract on this shortcut.
        if ('Build-LlmWikiArchitectureHealthIndex.ps1' -in $selectedToolNames) {
            $cachedIndex = Get-Content -LiteralPath (Join-Path $repositoryRoot '.llm-wiki/generated/architecture-health-index.json') -Raw | ConvertFrom-Json
            foreach ($name in @('dependencyViolations', 'untrackedProductionProjects', 'moduleCycleNodes')) {
                if ($null -eq $cachedIndex.summary.PSObject.Properties[$name]) { throw "Architecture cache is missing '$name'." }
                if ([int]$cachedIndex.summary.$name -ne 0) {
                    Write-Host "Architecture drift detected in cached index: $name=$($cachedIndex.summary.$name)."
                    exit 1
                }
            }
        }
        Write-Host "LLM Wiki affected pipeline cache hit: $(@($selectedToolNames).Count) generator(s), source and generated hashes unchanged."
        exit 0
    }
}

function Invoke-PipelineBatch([string]$StageName, [string[]]$ToolNames, [bool]$CheckMode) {
    $workers = [System.Collections.Generic.List[object]]::new()
    function Start-PipelineWorker([string]$toolName) {
        $scriptPath = [System.IO.Path]::GetFullPath((Join-Path $toolsRoot $toolName))
        $startInfo = New-Object System.Diagnostics.ProcessStartInfo
        $startInfo.FileName = $shellPath
        $startInfo.WorkingDirectory = $repositoryRoot
        $startInfo.UseShellExecute = $false
        $cacheableTools = @('Build-LlmWikiSymbolIndex.ps1', 'Build-LlmWikiQualityIndex.ps1', 'Build-LlmWikiBackendContractIndex.ps1', 'Build-LlmWikiFrontendIndex.ps1', 'Build-LlmWikiFrontendContractIndex.ps1', 'Build-LlmWikiArchitectureHealthIndex.ps1', 'Build-LlmWikiModulePages.ps1')
        $reuseArgument = if ($ReuseUnchangedChecks -and $toolName -in $cacheableTools) { ' -ReuseUnchangedCheck' } else { '' }
        $startInfo.Arguments = "-NoLogo -NoProfile -File `"$scriptPath`"$(if ($CheckMode) { ' -Check' } else { '' })$reuseArgument"
        $startInfo.EnvironmentVariables['GIT_CONFIG_COUNT'] = '1'
        $startInfo.EnvironmentVariables['GIT_CONFIG_KEY_0'] = 'core.safecrlf'
        $startInfo.EnvironmentVariables['GIT_CONFIG_VALUE_0'] = 'false'
        $process = New-Object System.Diagnostics.Process
        $process.StartInfo = $startInfo
        if (-not $process.Start()) { throw "Unable to start $toolName." }
        $workers.Add([pscustomobject]@{ tool = $toolName; process = $process; stopwatch = [System.Diagnostics.Stopwatch]::StartNew(); observed = $false; nextHeartbeat = 30 })
    }
    $failed = [System.Collections.Generic.List[string]]::new()
    $nextTool = 0
    try {
    while ($nextTool -lt $ToolNames.Count -or @($workers | Where-Object { -not $_.observed }).Count -gt 0) {
        # Refill each free slot immediately, retaining stage dependency barriers.
        while ($nextTool -lt $ToolNames.Count -and @($workers | Where-Object { -not $_.observed }).Count -lt $MaxConcurrency) {
            Start-PipelineWorker $ToolNames[$nextTool]
            $nextTool++
        }
        foreach ($worker in @($workers | Where-Object { -not $_.observed })) {
            if (-not $worker.process.HasExited) {
                if ($worker.stopwatch.Elapsed.TotalSeconds -ge $worker.nextHeartbeat) {
                    Write-Host " - $($worker.tool): still running ($([Math]::Round($worker.stopwatch.Elapsed.TotalSeconds))s)"
                    $worker.nextHeartbeat += 30
                }
                if ($worker.stopwatch.Elapsed.TotalSeconds -ge $ToolTimeoutSeconds) {
                    Stop-LlmWikiProcessTree -Process $worker.process
                    $worker.stopwatch.Stop()
                    $worker.observed = $true
                    $failed.Add("$($worker.tool) (timeout=${ToolTimeoutSeconds}s)")
                }
                continue
            }
            $worker.stopwatch.Stop()
            $worker.observed = $true
        }
        if (@($workers | Where-Object { -not $_.observed }).Count -gt 0) { Start-Sleep -Milliseconds 25 }
    }
    foreach ($worker in $workers) {
        $worker.process.WaitForExit()
        Write-Host " - $($worker.tool): $([Math]::Round($worker.stopwatch.Elapsed.TotalSeconds, 2))s"
        if (-not $worker.process.HasExited -or $worker.process.ExitCode -ne 0) {
            $failed.Add("$($worker.tool) (exit=$($worker.process.ExitCode))")
        } else {
            $script:completedToolTimings.Add([pscustomobject]@{ tool = $worker.tool; durationSeconds = $worker.stopwatch.Elapsed.TotalSeconds })
        }
    }
    if ($failed.Count -gt 0) {
        $failedToolNames = @($failed | ForEach-Object { ($_ -split ' \(exit=')[0] })
        $workspaceChangedPaths = @(if ($DeferPossiblyConcurrentStale) { @(Get-WorkspaceChangedPaths) } else { @() })
        $disposition = & (Join-Path $toolsRoot 'Get-LlmWikiStaleDisposition.ps1') `
            -FailedTool $failedToolNames `
            -WorkspaceChangedPath $workspaceChangedPaths
        $canDefer = $CheckMode -and $DeferPossiblyConcurrentStale -and [bool]$disposition.canDefer
        if ($canDefer) {
            $script:deferredIndexChecks = $true
            Write-Warning "Fast verification deferred $(@($disposition.artifacts).Count) stale index check(s) because every affected generated artifact is already modified in the working tree. This can indicate parallel Wiki work; do not overwrite those artifacts from this session."
            foreach ($artifact in @($disposition.artifacts)) { Write-Host " - deferred: $artifact" }
            Write-Host 'Run strict ./.llm-wiki/wiki.ps1 verify in the integration session before commit, push, or final handoff.'
            Write-Output ([pscustomobject]@{
                deferredStale = $true
                disposition = [string]$disposition.disposition
                artifacts = @($disposition.artifacts)
            })
            return
        }
        if ($CheckMode) {
            Write-Host ''
            Write-Host 'One or more compiled indexes are stale. Regenerate the complete dependency-aware set with:'
            Write-Host '  ./.llm-wiki/wiki.ps1 update'
            Write-Host 'For an iterative scoped refresh, use:'
            Write-Host '  ./.llm-wiki/wiki.ps1 update -AffectedOnly -Verify'
            Write-Host 'This one-command flow updates the dependency-aware set and resumes only verification stages invalidated by the new artifacts.'
        }
        throw "LLM Wiki index pipeline stage '$StageName' failed: $($failed -join ', ')"
    }
    } finally {
        foreach ($worker in $workers) {
            try { if (-not $worker.process.HasExited) { Stop-LlmWikiProcessTree -Process $worker.process } }
            finally { $worker.process.Dispose() }
        }
    }
}

$pipelineStopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$script:completedToolTimings = [Collections.Generic.List[object]]::new()
$updateLock = $null
$transactionRoot = $null
$backupSnapshot = $null
$transactionNeedsRecovery = $false
$pipelineReceiptRecorded = $false
$generatedRoot = Join-Path $repositoryRoot '.llm-wiki/generated'
try {
    if (-not $Check) {
        $gitDirectory = (Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @('rev-parse', '--absolute-git-dir') -FailureMessage 'Unable to resolve Git directory for the index transaction.').Lines[0].Trim()
        $transactionStateRoot = Join-Path $gitDirectory 'llm-wiki/index-transactions'
        $null = New-Item -ItemType Directory -Path $transactionStateRoot -Force
        $lockPath = Join-Path $transactionStateRoot 'update.lock'
        $lock = Enter-IndexUpdateLock $lockPath
        $updateLock = $lock.handle
        # Recovery has priority over reuse, including a matching pre-crash tree.
        Restore-OrphanedIndexTransaction -TransactionStateRoot $transactionStateRoot -GeneratedRoot $generatedRoot
        if ($ReuseUnchangedChecks -and @($selectedToolNames).Count -gt 0) {
            $pipelineCacheState = Get-PipelineCacheState $selectedToolNames
            if (Test-PipelineCacheReceipt $pipelineCacheState) {
                if ($lock.waited) {
                    Write-Host "Concurrent LLM Wiki index result reused after $([Math]::Round($lock.waitDurationSeconds, 2))s; inputs and outputs match."
                } else {
                    Write-Host "LLM Wiki index update cache hit: $(@($selectedToolNames).Count) generator(s), source and generated hashes unchanged."
                }
                return
            }
        }
        $transactionRoot = Join-Path $transactionStateRoot ([guid]::NewGuid().ToString('N'))
        $null = New-Item -ItemType Directory -Path $transactionRoot -Force
        $transactionState = [ordered]@{
            schemaVersion = 3; status = 'initializing'; ownerPid = $PID
            ownerStartTicks = (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks
            startedAtUtc = [DateTime]::UtcNow.ToString('o')
            backupManifestHash = ''; checkpointSnapshot = ''; checkpointManifestHash = ''
        }
        Write-IndexTransactionState $transactionRoot $transactionState
        $backupSnapshot = New-IndexSnapshot $generatedRoot (Join-Path $transactionRoot 'backup')
        $transactionState.status = 'in-progress'
        $transactionState.backupManifestHash = $backupSnapshot.manifestHash
        Write-IndexTransactionState $transactionRoot $transactionState
        $transactionNeedsRecovery = $true
        Write-Host "LLM Wiki index transaction started: rollback snapshot captured."
    }

    foreach ($stage in $stages) {
        $tools = @($stage.tools | Where-Object { $_ -in $selectedToolNames })
        if ($tools.Count -eq 0) { continue }
        Write-Host "LLM Wiki index stage: $($stage.name) ($($tools.Count) tool(s))"
        Invoke-PipelineBatch -StageName $stage.name -ToolNames $tools -CheckMode ([bool]$Check)
        if (-not $Check -and $transactionRoot) {
            $checkpointName = 'checkpoints/' + [guid]::NewGuid().ToString('N')
            $checkpoint = New-IndexSnapshot $generatedRoot (Join-Path $transactionRoot $checkpointName)
            $transactionState.checkpointSnapshot = $checkpointName
            $transactionState.checkpointManifestHash = $checkpoint.manifestHash
            $transactionState['completedStage'] = $stage.name
            $transactionState['checkpointedAtUtc'] = [DateTime]::UtcNow.ToString('o')
            Write-IndexTransactionState $transactionRoot $transactionState
            Write-Host "LLM Wiki index checkpoint saved after stage '$($stage.name)'."
        }
    }
    if (-not $Check -and $transactionRoot) {
        $semanticNoOps = @(Restore-LlmWikiSemanticNoOpArtifacts `
            -GeneratedRoot $generatedRoot `
            -BackupRoot (Join-Path $backupSnapshot.path 'content'))
        if ($semanticNoOps.Count -gt 0) { Write-Host "LLM Wiki semantic no-op suppression restored $($semanticNoOps.Count) unchanged generated artifact(s)." }
    }
    if ($ReuseUnchangedChecks -and @($selectedToolNames).Count -gt 0) {
        $finalPipelineCacheState = Get-PipelineCacheState $selectedToolNames
        if ($finalPipelineCacheState.inputFingerprint -cne $pipelineCacheState.inputFingerprint -or
            $finalPipelineCacheState.runtimeFingerprint -cne $pipelineCacheState.runtimeFingerprint) {
            throw 'LLM Wiki index inputs changed during generation; no reusable receipt will be published.'
        }
    }
    if (-not $Check -and $transactionRoot) {
        $transactionState.status = 'committed'
        $transactionState['completedAtUtc'] = [DateTime]::UtcNow.ToString('o')
        Write-IndexTransactionState $transactionRoot $transactionState
        $transactionNeedsRecovery = $false
    }
    if (-not $Check -and $ReuseUnchangedChecks -and @($selectedToolNames).Count -gt 0) {
        Write-PipelineCacheReceipt $finalPipelineCacheState
        $pipelineReceiptRecorded = $true
    }
} catch {
    if ($transactionNeedsRecovery) {
        Write-Warning 'LLM Wiki index update failed; restoring the generated tree from the transaction snapshot.'
        Restore-IndexSnapshot $backupSnapshot.path $backupSnapshot.manifestHash $generatedRoot $transactionRoot
        $transactionNeedsRecovery = $false
    }
    throw
} finally {
    if ($updateLock) { $updateLock.Dispose() }
    if ($transactionRoot -and -not $transactionNeedsRecovery) {
        Remove-IndexTransactionDirectory $transactionRoot $transactionStateRoot
    }
}
$pipelineStopwatch.Stop()
Add-LlmWikiIndexTimings -RepositoryRoot $repositoryRoot -Mode $timingMode -Timings @($script:completedToolTimings)
if (-not $script:deferredIndexChecks -and -not $pipelineReceiptRecorded -and $ReuseUnchangedChecks -and @($selectedToolNames).Count -gt 0) {
    Write-PipelineCacheReceipt $finalPipelineCacheState
}
Write-Host "LLM Wiki index pipeline completed in $(if ($Check) { 'check' } else { 'update' }) mode in $([Math]::Round($pipelineStopwatch.Elapsed.TotalSeconds, 2))s."
if ($Check -and -not $script:deferredIndexChecks -and -not $AffectedOnly -and -not $RequiredOnly -and $Area -eq 'All') {
    & (Join-Path $toolsRoot 'Write-LlmWikiIndexVerificationReceipt.ps1') -ReceiptKind Generation
}
if ($AffectedOnly) {
    $summaryTools = @($selectedToolNames | Sort-Object)
    $summaryPaths = @($normalizedChangedPaths)
    $summaryLayers = [Collections.Generic.List[string]]::new()
    if (@($summaryPaths | Where-Object { $_ -match '^FoodDiary\.Web\.Client/' }).Count -gt 0) { $summaryLayers.Add('Frontend') }
    if (@($summaryPaths | Where-Object { $_ -match 'Presentation|Web\.Api|Snapshots/' }).Count -gt 0) { $summaryLayers.Add('API/Presentation') }
    if (@($summaryPaths | Where-Object { $_ -match 'Application' }).Count -gt 0) { $summaryLayers.Add('Application') }
    if (@($summaryPaths | Where-Object { $_ -match 'Infrastructure|Persistence' }).Count -gt 0) { $summaryLayers.Add('Infrastructure') }
    if (@($summaryPaths | Where-Object { $_ -match 'Domain' }).Count -gt 0) { $summaryLayers.Add('Domain') }
    if (@($summaryPaths | Where-Object { $_ -match '(?i)(^|/)(tests?|__tests__)/|\.Tests?/' }).Count -gt 0) { $summaryLayers.Add('Tests') }
    Write-Host 'LLM Wiki index summary:'
    Write-Host " - scope: $(@($normalizedChangedPaths).Count) changed path(s)"
    Write-Host " - tier: $(if ($RequiredOnly) { 'required contracts/navigation' } else { 'all affected, including analytics' })"
    Write-Host " - generators: $(if ($summaryTools.Count -gt 0) { $summaryTools -join ', ' } else { 'none' })"
    Write-Host " - transaction: $(if ($Check) { 'read-only check' } else { 'atomic update with semantic no-op suppression' })"
    Write-Host " - layers: $(if ($summaryLayers.Count -gt 0) { @($summaryLayers | Sort-Object -Unique) -join ', ' } else { 'Wiki/tooling only' })"
    Write-Host " - API snapshot review: $(if (@($summaryPaths | Where-Object { $_ -match 'Presentation|Web\.Api|Snapshots/' }).Count -gt 0) { 'required/relevant' } else { 'not indicated by paths' })"
    Write-Host " - migration review: $(if (@($summaryPaths | Where-Object { $_ -match '(?i)Migrations?/' }).Count -gt 0) { 'required' } else { 'not indicated by paths' })"
    Write-Host " - analytical indexes: $(if ($RequiredOnly) { 'deferred until publication-finalization' } else { 'included when affected' })"
}
