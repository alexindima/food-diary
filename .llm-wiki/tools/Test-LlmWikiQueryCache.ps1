$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'LlmWikiQueryCache.ps1')
$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("llm-wiki-query-cache-" + [guid]::NewGuid().ToString('N'))
try {
    $null = New-Item -ItemType Directory -Path $tempRoot -Force
    & git -C $tempRoot init --quiet
    & git -C $tempRoot config user.email 'wiki-cache@example.invalid'
    & git -C $tempRoot config user.name 'Wiki Cache Test'
    [IO.File]::WriteAllText((Join-Path $tempRoot 'source.txt'), 'one', [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $tempRoot 'unrelated.txt'), 'one', [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $tempRoot 'dependency.txt'), 'one', [Text.UTF8Encoding]::new($false))
    & git -C $tempRoot add source.txt unrelated.txt dependency.txt
    & git -C $tempRoot commit --quiet -m initial
    if ($LASTEXITCODE -ne 0) { throw 'Unable to create query-cache test repository.' }

    function Assert-SnapshotParity([string]$Scenario, [switch]$ExpectFallback) {
        $status = Get-LlmWikiSimpleWorktreeStatus $tempRoot
        if (($null -eq $status) -ne [bool]$ExpectFallback) { throw "Unexpected Git status route for $Scenario." }
        $actual = Get-LlmWikiChangeSetSnapshot $tempRoot
        $expected = & {
            function Get-LlmWikiSimpleWorktreeStatus { return }
            Get-LlmWikiChangeSetSnapshot $tempRoot
        }
        if ($actual.fingerprint -cne $expected.fingerprint -or $actual.head -cne $expected.head -or
            ($actual.changedPaths -join [char]0) -cne ($expected.changedPaths -join [char]0)) {
            throw "Git status changed the workspace fingerprint for $Scenario."
        }
    }
    Assert-SnapshotParity 'clean'
    & {
        function Invoke-LlmWikiGitCommand {
            $records = @("# branch.oid $('a' * 40)", '? ./a\b.txt', '? a/b.txt', "? $([char]0xFEFF)other.txt", '')
            [pscustomobject]@{ ExitCode = 0; StandardError = ''; StandardOutput = $records -join [char]0 }
        }
        $parsed = Get-LlmWikiSimpleWorktreeStatus $tempRoot
        if (($parsed.paths -join '|') -cne 'a/b.txt|other.txt') { throw 'Non-canonical Git paths lost normalization or uniqueness.' }
    }
    $extra = 'файл с пробелом.txt'
    $moved = 'new name.txt'
    $extraPath = Join-Path $tempRoot $extra
    [IO.File]::WriteAllText($extraPath, 'abc')
    Assert-SnapshotParity 'untracked'
    & git -C $tempRoot add -- $extra
    & git -C $tempRoot commit --quiet -m fixture
    & git -C $tempRoot mv -- $extra $moved
    Assert-SnapshotParity 'staged move'
    & git -C $tempRoot mv -- $moved $extra
    [IO.File]::WriteAllText($extraPath, 'def')
    & git -C $tempRoot add -- $extra
    [IO.File]::WriteAllText($extraPath, 'abc')
    Assert-SnapshotParity 'unstaged edit cancels staged edit' -ExpectFallback
    & git -C $tempRoot add -- $extra
    [IO.File]::Delete($extraPath)
    Assert-SnapshotParity 'deletion'

    # Cross the worker threshold with tracked and untracked paths in a
    # different order from Git. Build the expected digest from exact bytes.
    $batch = Join-Path $tempRoot 'batch'
    $null = [IO.Directory]::CreateDirectory($batch)
    $binary = Join-Path $batch 'Ёж = 1.dat'
    $bytes = [byte[]]::new(131073)
    [Random]::new(42).NextBytes($bytes)
    [IO.File]::WriteAllBytes($binary, $bytes)
    foreach ($i in 1..64) { [IO.File]::WriteAllText((Join-Path $batch "part $i.txt"), "part $i") }
    [IO.File]::WriteAllText((Join-Path $batch 'empty.txt'), '')
    if (('System.IO.EnumerationOptions' -as [type]) -and $null -eq (Get-LlmWikiSnapshotFileHasher)) {
        throw 'Native snapshot hashing is unavailable on a supported runtime.'
    }
    Assert-SnapshotParity 'mixed batch'
    $hashes = $null
    $snapshot = Get-LlmWikiChangeSetSnapshot $tempRoot -ContentHashesOut ([ref]$hashes)
    $expectedPaths = @(@($extra) + @(Get-ChildItem -LiteralPath $batch -File | ForEach-Object { "batch/$($_.Name)" }) | Sort-Object -Unique)
    if (($snapshot.changedPaths -join [char]0) -cne ($expectedPaths -join [char]0) -or $hashes.Count -ne $expectedPaths.Count) {
        throw 'Batch snapshot changed path ordering or membership.'
    }
    $lines = @(foreach ($path in $expectedPaths) {
        $digest = if ($path -ceq $extra) { '<missing>' } else {
            (Get-FileHash -LiteralPath (Join-Path $tempRoot $path) -Algorithm SHA256).Hash.ToLowerInvariant()
        }
        if ($hashes[$path] -cne $digest) { throw "Wrong raw content hash for $path." }
        "$path=$digest"
    })
    $expected = Get-LlmWikiSha256 ((@("head=$($snapshot.head)") + $lines) -join [char]10)
    $portable = & {
        function Get-LlmWikiSnapshotFileHasher { return }
        Get-LlmWikiChangeSetSnapshot $tempRoot
    }
    if ($snapshot.fingerprint -cne $expected -or $portable.fingerprint -cne $expected) {
        throw 'Batch and portable snapshot fingerprints must match the raw file digests.'
    }
    $timestamp = [IO.File]::GetLastWriteTimeUtc($binary)
    $bytes[-1] = $bytes[-1] -bxor 1
    [IO.File]::WriteAllBytes($binary, $bytes)
    [IO.File]::SetLastWriteTimeUtc($binary, $timestamp)
    if ((Get-LlmWikiChangeSetSnapshot $tempRoot).fingerprint -ceq $expected) {
        throw 'Batch hashing missed a same-time edit beyond the first read buffer.'
    }
    if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) {
        $lease = [IO.File]::Open($binary, 'Open', 'Read', 'None')
        try {
            $failed = $false
            $partial = $null
            try { $null = Get-LlmWikiChangeSetSnapshot $tempRoot -ContentHashesOut ([ref]$partial) }
            catch { if ($_.Exception.GetBaseException() -isnot [IO.IOException]) { throw }; $failed = $true }
            if (-not $failed -or $null -ne $partial) { throw 'A failed batch read published incomplete hashes.' }
        } finally { $lease.Dispose() }
    }

    $arguments = @{ Intent = 'same request'; Paths = @('source.txt') }
    $first = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace test -Arguments $arguments -RelevantPath 'source.txt' -DependencyPath 'dependency.txt'
    if (Read-LlmWikiQueryCache -Entry $first) { throw 'A cache miss returned content.' }
    Write-LlmWikiQueryCache -Entry $first -Content '{"value":1}'
    Write-LlmWikiQueryCache -Entry $first -Content '{"value":1}'
    if ((Read-LlmWikiQueryCache -Entry $first) -cne '{"value":1}') { throw 'Recorded query cache content was not reused.' }
    [IO.File]::WriteAllText($first.path, '{broken', [Text.UTF8Encoding]::new($false))
    if (Read-LlmWikiQueryCache -Entry $first) { throw 'A corrupt query-cache entry was returned.' }
    if (Test-Path -LiteralPath $first.path) { throw 'A corrupt query-cache entry was not removed.' }
    Write-LlmWikiQueryCache -Entry $first -Content '{"value":1}'
    $alreadyRemovedPath = Join-Path (Split-Path -Parent $first.path) 'already-removed.json'
    [IO.File]::WriteAllText($alreadyRemovedPath, '{}', [Text.UTF8Encoding]::new($false))
    Remove-LlmWikiQueryCacheFileIfPresent -Path $alreadyRemovedPath
    Remove-LlmWikiQueryCacheFileIfPresent -Path $alreadyRemovedPath
    if (Test-Path -LiteralPath $alreadyRemovedPath) { throw 'Idempotent query-cache removal retained a stale entry.' }

    $retentionDirectory = Join-Path $tempRoot 'retention-cache'
    foreach ($index in 1..12) {
        $retentionEntry = [pscustomobject]@{
            path = Join-Path $retentionDirectory "$index.json"
            metadataPath = Join-Path $retentionDirectory "latest-$index.meta"
            head = $first.head; changeSetFingerprint = $first.changeSetFingerprint
            dependencyFingerprint = $first.dependencyFingerprint; argumentFingerprint = "$index"
        }
        Write-LlmWikiQueryCache -Entry $retentionEntry -Content '{}' -Retain 5
    }
    if (@(Get-ChildItem -LiteralPath $retentionDirectory -Filter '*.json').Count -ne 5 -or
        @(Get-ChildItem -LiteralPath $retentionDirectory -Filter '*.meta').Count -ne 5) {
        throw 'Query-cache retention did not bound both results and diagnostic metadata.'
    }
    if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) {
        $leasedPath = Join-Path $retentionDirectory 'leased.json'
        [IO.File]::WriteAllText($leasedPath, '{}')
        [IO.File]::SetLastWriteTimeUtc($leasedPath, [DateTime]::UtcNow.AddDays(-1))
        $lease = [IO.File]::Open($leasedPath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try {
            Write-LlmWikiQueryCache -Entry $retentionEntry -Content '{"published":true}' -Retain 5
            if ((Read-LlmWikiQueryCache -Entry $retentionEntry) -cne '{"published":true}') { throw 'Retention sharing conflict lost a published result.' }
        } finally { $lease.Dispose() }
        Write-LlmWikiQueryCache -Entry $retentionEntry -Content '{"published":true}' -Retain 5
        if ([IO.File]::Exists($leasedPath)) { throw 'Released cache reader lease prevented later retention cleanup.' }
    }

    [IO.File]::WriteAllText((Join-Path $tempRoot 'unrelated.txt'), 'two', [Text.UTF8Encoding]::new($false))
    $unrelated = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace test -Arguments $arguments -RelevantPath 'source.txt' -DependencyPath 'dependency.txt'
    if ($unrelated.fingerprint -cne $first.fingerprint) { throw 'An unrelated workspace edit invalidated a scoped query cache entry.' }
    if ((Read-LlmWikiQueryCache -Entry $unrelated) -cne '{"value":1}') { throw 'Scoped cache did not survive an unrelated workspace edit.' }

    [IO.File]::WriteAllText((Join-Path $tempRoot 'source.txt'), 'two', [Text.UTF8Encoding]::new($false))
    $changed = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace test -Arguments $arguments -RelevantPath 'source.txt' -DependencyPath 'dependency.txt'
    if ($changed.fingerprint -ceq $first.fingerprint) { throw 'A source edit did not invalidate the query cache.' }
    if ($changed.missReason -cne 'relevant workspace paths changed') { throw "Scoped cache reported the wrong source miss reason: $($changed.missReason)" }
    Write-LlmWikiQueryCache -Entry $changed -Content '{"value":2}'
    $latencyAst = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Measure-LlmWikiContextLatency.ps1'), [ref]$null, [ref]$null)
    $fingerprintFunction = $latencyAst.Find({ param($Node) $Node -is [Management.Automation.Language.FunctionDefinitionAst] -and $Node.Name -eq 'Get-WorkspaceFingerprint' }, $true)
    & {
        $repositoryRoot = $tempRoot
        . ([scriptblock]::Create($fingerprintFunction.Extent.Text))
        $beforeFingerprint = Get-WorkspaceFingerprint
        $beforeStatus = (& git -C $tempRoot status --porcelain=v1) -join "`n"
        $sourcePath = Join-Path $tempRoot 'source.txt'
        $sourceTimestamp = [IO.File]::GetLastWriteTimeUtc($sourcePath)
        [IO.File]::WriteAllText($sourcePath, 'six', [Text.UTF8Encoding]::new($false))
        [IO.File]::SetLastWriteTimeUtc($sourcePath, $sourceTimestamp)
        $afterFingerprint = Get-WorkspaceFingerprint
        $afterStatus = (& git -C $tempRoot status --porcelain=v1) -join "`n"
        if ($beforeStatus -cne $afterStatus -or $beforeFingerprint -ceq $afterFingerprint) {
            throw 'Context measurement missed changed content with unchanged status, size and timestamp.'
        }
        [IO.File]::WriteAllText($sourcePath, 'two', [Text.UTF8Encoding]::new($false))
        [IO.File]::SetLastWriteTimeUtc($sourcePath, $sourceTimestamp)
    }
    [IO.File]::WriteAllText((Join-Path $tempRoot 'dependency.txt'), 'two', [Text.UTF8Encoding]::new($false))
    $dependencyChanged = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace test -Arguments $arguments -RelevantPath 'source.txt' -DependencyPath 'dependency.txt'
    if ($dependencyChanged.fingerprint -ceq $changed.fingerprint) { throw 'A dependent index edit did not invalidate the query cache.' }
    if ($dependencyChanged.missReason -cne 'dependent Wiki indexes changed') { throw "Scoped cache reported the wrong dependency miss reason: $($dependencyChanged.missReason)" }
    $differentArguments = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace test -Arguments @{ Intent = 'different request' }
    if ($differentArguments.fingerprint -ceq $changed.fingerprint) { throw 'Changed arguments did not invalidate the query cache.' }

    function Get-VerifiedTestWorkspace {
        $snapshot = Get-LlmWikiChangeSetSnapshot -RepositoryRoot $tempRoot
        [pscustomobject]@{
            repositoryRoot = $tempRoot
            head = $snapshot.head
            fingerprint = $snapshot.fingerprint
            changedPathCount = @($snapshot.changedPaths).Count
            fresh = $true
        }
    }
    $verifiedWorkspace = Get-VerifiedTestWorkspace
    $ordinary = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace verified-test -Arguments $arguments -DependencyPath 'dependency.txt'
    $originalSnapshotFunction = (Get-Item Function:\Get-LlmWikiChangeSetSnapshot).ScriptBlock
    try {
        function Get-LlmWikiChangeSetSnapshot { throw 'A verified request repeated its workspace scan.' }
        $verified = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace verified-test -Arguments $arguments -DependencyPath 'dependency.txt' -VerifiedWorkspace $verifiedWorkspace
        if ($verified.fingerprint -cne $ordinary.fingerprint -or $verified.workspacePathCount -ne $ordinary.workspacePathCount) { throw 'Request-local reuse changed the cache identity or workspace diagnostics.' }
        Write-LlmWikiQueryCache -Entry $verified -Content '{"value":3}'
        if ((Read-LlmWikiQueryCache -Entry $verified) -cne '{"value":3}') { throw 'Request-local workspace reuse lost a cached result.' }
    } finally {
        Set-Item Function:\Get-LlmWikiChangeSetSnapshot -Value $originalSnapshotFunction
    }
    foreach ($scenario in @('different-repository', 'scoped', 'stale', 'string-freshness', 'invalid-fingerprint', 'negative-count', 'missing-head')) {
        $candidate = $verifiedWorkspace | Select-Object *
        $candidateArguments = @{ RepositoryRoot=$tempRoot; Namespace='verified-test'; Arguments=$arguments; VerifiedWorkspace=$candidate }
        switch ($scenario) {
            'different-repository' { $candidate.repositoryRoot = [IO.Path]::GetTempPath() }
            'scoped' { $candidateArguments.RelevantPath = 'source.txt' }
            'stale' { $candidate.fresh = $false }
            'string-freshness' { $candidate.fresh = 'false' }
            'invalid-fingerprint' { $candidate.fingerprint = 'invalid' }
            'negative-count' { $candidate.changedPathCount = -1 }
            'missing-head' { $candidate.PSObject.Properties.Remove('head') }
        }
        $rejected = $false
        try { $null = Get-LlmWikiQueryCacheEntry @candidateArguments } catch { $rejected = $true }
        if (-not $rejected) { throw "Unsafe request-local workspace was accepted: $scenario" }
    }
    $sourcePath = Join-Path $tempRoot 'source.txt'
    $sourceTimestamp = [IO.File]::GetLastWriteTimeUtc($sourcePath)
    [IO.File]::WriteAllText($sourcePath, 'six', [Text.UTF8Encoding]::new($false))
    [IO.File]::SetLastWriteTimeUtc($sourcePath, $sourceTimestamp)
    $nextRequest = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace verified-test -Arguments $arguments -DependencyPath 'dependency.txt' -VerifiedWorkspace (Get-VerifiedTestWorkspace)
    if ($nextRequest.fingerprint -ceq $verified.fingerprint -or (Read-LlmWikiQueryCache -Entry $nextRequest)) { throw 'A new request reused context after a same-size/same-time source edit.' }
    [IO.File]::WriteAllText((Join-Path $tempRoot 'dependency.txt'), 'three', [Text.UTF8Encoding]::new($false))
    $nextDependency = Get-LlmWikiQueryCacheEntry -RepositoryRoot $tempRoot -Namespace verified-test -Arguments $arguments -DependencyPath 'dependency.txt' -VerifiedWorkspace (Get-VerifiedTestWorkspace)
    if ($nextDependency.dependencyFingerprint -ceq $nextRequest.dependencyFingerprint) { throw 'Workspace reuse skipped dependency validation.' }
    Write-Host 'LLM Wiki query-cache smoke passed: exact reuse, idempotent stale removal, scoped invalidation, dependency lineage, and miss diagnostics work.'
    Write-Host 'Request-local workspace reuse passed: one scan, repository/scope/staleness guards, repeated content edits and independent dependency hashing.'
} finally {
    $resolvedTempRoot = [IO.Path]::GetFullPath($tempRoot)
    $temporaryParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
    if (-not $resolvedTempRoot.StartsWith($temporaryParent, [StringComparison]::OrdinalIgnoreCase) -or
        [IO.Path]::GetFileName($resolvedTempRoot) -notmatch '^llm-wiki-query-cache-[a-f0-9]{32}$') { throw 'Refusing to remove an unexpected query-cache test directory.' }
    if (Test-Path -LiteralPath $resolvedTempRoot) { Remove-Item -LiteralPath $resolvedTempRoot -Recurse -Force }
}
