[CmdletBinding()]
param(
    [ValidateSet('Generation', 'Verification', 'Status')]
    [string]$ReceiptKind = 'Verification',
    [switch]$CompletedFullVerification
)

$ErrorActionPreference = 'Stop'
if ($ReceiptKind -eq 'Verification' -and -not $CompletedFullVerification) {
    Write-Host 'Selected verification passed; full verification status is unchanged. Run wiki.ps1 verify-full for the full gate.'
    return
}
. (Join-Path $PSScriptRoot 'LlmWikiGitPaths.ps1')

function Get-OrderedReceiptPaths([string[]]$Paths, [StringComparer]$Order) {
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    [string[]]$ordered = @($Paths | Where-Object { $seen.Add($_) })
    [Array]::Sort($ordered, $Order)
    $ordered
}

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$manifestPath = Join-Path $repositoryRoot '.llm-wiki/policies/query-indexes.json'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "Wiki query-index manifest is missing: $manifestPath"
}
try { $indexManifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json }
catch { throw "Wiki query-index manifest is invalid: $($_.Exception.Message)" }
$manifestPaths = @($indexManifest.paths | ForEach-Object { ([string]$_).Replace('\', '/') } |
    Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
$indexPaths = @(Get-OrderedReceiptPaths $manifestPaths ([StringComparer]::Ordinal))
if ([int]$indexManifest.schemaVersion -ne 1 -or $indexPaths.Count -eq 0 -or
    @($indexPaths | Where-Object { [IO.Path]::IsPathRooted($_) -or $_ -match '(^|/)\.\.(/|$)' }).Count -gt 0) {
    throw 'Wiki query-index manifest must use schemaVersion 1 and contain only repository-relative paths.'
}

function Add-Text([Security.Cryptography.IncrementalHash]$Hash, [string]$Value) {
    $Hash.AppendData([Text.Encoding]::UTF8.GetBytes($Value))
}

$head = (Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @('rev-parse', 'HEAD') -FailureMessage 'Unable to resolve HEAD for the Wiki index verification receipt.').Lines[0].Trim()
function Get-GitBlobHashes([string[]]$Paths) {
    # Native file redirection avoids Windows PowerShell's stdin BOM. Both
    # output streams and the complete process lifetime have a bounded wait.
    $stdinPath = [IO.Path]::GetTempFileName()
    $process = $null
    $started = $false
    try {
        [IO.File]::WriteAllText($stdinPath, ($Paths -join "`n"), [Text.UTF8Encoding]::new($false))
        $start = [Diagnostics.ProcessStartInfo]::new()
        $start.WorkingDirectory = $repositoryRoot
        $start.UseShellExecute = $false; $start.CreateNoWindow = $true
        $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
        $start.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
        $start.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
        Clear-LlmWikiGitRepositoryEnvironment $start
        $start.EnvironmentVariables['FD_WIKI_HASH_INPUT'] = $stdinPath
        if ([Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT) {
            $start.FileName = 'cmd.exe'
            $start.EnvironmentVariables['FD_WIKI_HASH_GIT'] = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
            $start.Arguments = '/d /s /v:off /c ""%FD_WIKI_HASH_GIT%" hash-object --stdin-paths <"%FD_WIKI_HASH_INPUT%""'
        } else {
            $start.FileName = '/bin/sh'
            $start.ArgumentList.Add('-c')
            $start.ArgumentList.Add('git hash-object --stdin-paths < "$FD_WIKI_HASH_INPUT"')
        }
        $process = [Diagnostics.Process]::new(); $process.StartInfo = $start
        if (-not $process.Start()) { throw 'Unable to start Git source hashing.' }
        $started = $true
        $stdout = $process.StandardOutput.ReadToEndAsync(); $stderr = $process.StandardError.ReadToEndAsync()
        Wait-LlmWikiGitProcess $process $stdout $stderr 30
        $output = [string]$stdout.GetAwaiter().GetResult()
        $errorOutput = [string]$stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw "Git source hashing failed: $($errorOutput.Trim())" }
        return @($output -split '\r?\n' | Where-Object { $_ })
    } finally {
        if ($started -and -not $process.HasExited) { $process.Kill() }
        if ($null -ne $process) { $process.Dispose() }
        [IO.File]::Delete($stdinPath)
    }
}

$deletedPaths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
[string[]]$deleted = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '--deleted') -FailureMessage 'Unable to enumerate deleted paths for the Wiki index verification receipt.')
$deletedPaths.UnionWith($deleted)
$sourceCandidates = @(Invoke-LlmWikiGitPathList -RepositoryRoot $repositoryRoot -Arguments @('ls-files', '-co', '--exclude-standard') -FailureMessage 'Unable to enumerate source paths for the Wiki index verification receipt.') | Where-Object {
    $_ -and $_ -notmatch '^\.llm-wiki/(?:generated|reviews)/' -and
    $_ -notmatch '^\.artifacts/' -and $_ -notmatch '(?i)(review-receipt|source-impact-review)' -and
    -not $deletedPaths.Contains($_)
}
$sourcePaths = @(Get-OrderedReceiptPaths $sourceCandidates ([StringComparer]::OrdinalIgnoreCase))
$sourceHashes = @(Get-GitBlobHashes $sourcePaths)
if ($sourceHashes.Count -ne $sourcePaths.Count) {
    throw "Git hashed $($sourceHashes.Count) source files for $($sourcePaths.Count) repository paths."
}

$sourceHash = [Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
try {
    for ($index = 0; $index -lt $sourcePaths.Count; $index++) {
        Add-Text $sourceHash "$($sourcePaths[$index]):$($sourceHashes[$index])`n"
    }
    $sourceFingerprint = ([BitConverter]::ToString($sourceHash.GetHashAndReset()) -replace '-', '').ToLowerInvariant()
} finally { $sourceHash.Dispose() }

$indexHash = [Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
try {
    foreach ($path in $indexPaths) {
        $absolutePath = Join-Path $repositoryRoot $path
        if (-not (Test-Path -LiteralPath $absolutePath -PathType Leaf)) { throw "Required Wiki index is missing: $path" }
        Add-Text $indexHash $path
        $indexHash.AppendData([IO.File]::ReadAllBytes($absolutePath))
    }
    $indexFingerprint = ([BitConverter]::ToString($indexHash.GetHashAndReset()) -replace '-', '').ToLowerInvariant()
} finally { $indexHash.Dispose() }

$gitDirectory = (Invoke-LlmWikiGitCommand -RepositoryRoot $repositoryRoot -Arguments @('rev-parse', '--absolute-git-dir') -FailureMessage 'Unable to resolve the Git directory for the Wiki index verification receipt.').Lines[0].Trim()
$generationReceiptPath = Join-Path $gitDirectory 'llm-wiki/index-generation.json'
if ($ReceiptKind -eq 'Status') {
    $states = [ordered]@{ schemaVersion = 1; gitHead = $head; sourceFingerprint = $sourceFingerprint; indexFingerprint = $indexFingerprint }
    foreach ($kind in @('generation', 'verification')) {
        $path = Join-Path $gitDirectory "llm-wiki/index-$kind.json"
        $saved = if (Test-Path -LiteralPath $path -PathType Leaf) {
            try { Get-Content -LiteralPath $path -Raw | ConvertFrom-Json } catch { $null }
        } else { $null }
        $states[$kind] = [ordered]@{
            state = if ($null -eq $saved) { 'unverified' }
                elseif ([string]$saved.sourceFingerprint -ceq $sourceFingerprint -and [string]$saved.indexFingerprint -ceq $indexFingerprint) { 'verified' }
                else { 'stale' }
            checkedAtUtc = if ($null -ne $saved) { $saved.verifiedAtUtc } else { $null }
        }
    }
    $states | ConvertTo-Json -Depth 4
    return
}
if ($ReceiptKind -eq 'Verification') {
    $generationReceipt = if (Test-Path -LiteralPath $generationReceiptPath -PathType Leaf) {
        try { Get-Content -LiteralPath $generationReceiptPath -Raw | ConvertFrom-Json } catch { $null }
    } else { $null }
    if ($null -eq $generationReceipt -or
        [string]$generationReceipt.sourceFingerprint -cne $sourceFingerprint -or
        [string]$generationReceipt.indexFingerprint -cne $indexFingerprint) {
        Write-Host 'Selected verification passed; full index generation remains unverified. Run Invoke-LlmWikiIndexPipeline.ps1 -Check before recording a full verification receipt.'
        return
    }
}
$receiptPath = if ($ReceiptKind -eq 'Generation') { $generationReceiptPath } else { Join-Path $gitDirectory 'llm-wiki/index-verification.json' }
$null = New-Item -ItemType Directory -Path (Split-Path -Parent $receiptPath) -Force
$receipt = [ordered]@{
    schemaVersion = 1
    kind = $ReceiptKind.ToLowerInvariant()
    gitHead = $head
    sourceFingerprint = $sourceFingerprint
    indexFingerprint = $indexFingerprint
    verifiedAtUtc = [DateTime]::UtcNow.ToString('o')
}
$temporaryPath = "$receiptPath.$PID.tmp"
[IO.File]::WriteAllText($temporaryPath, (($receipt | ConvertTo-Json) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $temporaryPath -Destination $receiptPath -Force
Write-Host "Wiki index $($ReceiptKind.ToLowerInvariant()) receipt recorded for $($head.Substring(0, 10))."
