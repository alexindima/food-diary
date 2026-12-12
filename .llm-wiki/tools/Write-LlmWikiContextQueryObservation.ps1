[CmdletBinding()]
param(
    [ValidateRange(0, 1000000)]
    [double]$DurationMs,
    [ValidateRange(0, 1000)]
    [int]$QueryTermCount,
    [ValidateRange(0, 1000)]
    [int]$CandidateCount,
    [string]$TopLayer,
    [string]$TopRole,
    [bool]$Ready = $true,
    [string]$OutputPath = '.artifacts/llm-wiki/context-query-observations.jsonl'
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$path = if ([IO.Path]::IsPathRooted($OutputPath)) {
    [IO.Path]::GetFullPath($OutputPath)
} else {
    [IO.Path]::GetFullPath((Join-Path $repositoryRoot $OutputPath))
}
$null = New-Item -ItemType Directory -Path (Split-Path -Parent $path) -Force
# Round the reported milliseconds, so binary floating-point residue cannot
# turn a decimal midpoint such as 12.345 into a value above the midpoint.
$milliseconds = [decimal]::Parse(
    $DurationMs.ToString('R', [Globalization.CultureInfo]::InvariantCulture),
    [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture)
$entry = [pscustomobject][ordered]@{
    schemaVersion = 1
    observedAtUtc = [DateTimeOffset]::UtcNow.ToString('O')
    durationMs = [decimal]::Round($milliseconds, 2, [MidpointRounding]::ToEven)
    queryTermCount = $QueryTermCount
    candidateCount = $CandidateCount
    topLayer = $(if ([string]::IsNullOrWhiteSpace($TopLayer)) { 'unknown' } else { $TopLayer })
    topRole = $(if ([string]::IsNullOrWhiteSpace($TopRole)) { 'unknown' } else { $TopRole })
    ready = $Ready
}
$line = ($entry | ConvertTo-Json -Compress) + [Environment]::NewLine
$bytes = [Text.UTF8Encoding]::new($false).GetBytes($line)
$pathHashBytes = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($path.ToLowerInvariant()))
$mutexName = 'Local\LlmWikiContextObservation-' + [Convert]::ToHexString($pathHashBytes)
$mutex = [Threading.Mutex]::new($false, $mutexName)
$lockTaken = $false
try {
    try { $lockTaken = $mutex.WaitOne([TimeSpan]::FromSeconds(10)) }
    catch [Threading.AbandonedMutexException] { $lockTaken = $true }
    if (-not $lockTaken) {
        throw "Timed out waiting to append context query observation to '$path'."
    }
    $stream = [IO.File]::Open($path, [IO.FileMode]::Append, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
} finally {
    if ($lockTaken) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
