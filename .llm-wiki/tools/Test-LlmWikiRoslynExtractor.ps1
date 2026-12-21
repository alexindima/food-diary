[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'roslyn-extractor/LlmWiki.RoslynExtractor.csproj'
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$artifactRoot = Join-Path $repositoryRoot ".artifacts/llm-wiki/roslyn-regression/$PID"
$fixtureRoot = Join-Path ([System.IO.Path]::GetTempPath()) "llm-wiki-roslyn-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
try {
    Set-Content -LiteralPath (Join-Path $fixtureRoot 'Fixture.csproj') -Value '<Project Sdk="Microsoft.NET.Sdk" />' -Encoding utf8
    $fixtureDirectory = Join-Path $fixtureRoot 'Features/Coverage'
    New-Item -ItemType Directory -Path $fixtureDirectory -Force | Out-Null
    $fixture = Join-Path $fixtureDirectory 'Fixture.cs'
    @'
// public class FakeComment { }
namespace Fixture;
using System.Collections.Generic;
public sealed class RealHandler : IRequestHandler<RealCommand> {
    private const string FakeString = "public class FakeStringClass { }";
    public Task HandleAsync() => sender.Send(new RealCommand());
    public void Configure(IServiceCollection services) {
        services.AddScoped<IRealService, RealService>();
    }
    public void ResolveOverload() => Overloaded(42);
    public bool SelectsNamespace() => string.Equals(typeof(RealHandler).Namespace, "Fixture.Production.Controllers", StringComparison.Ordinal);
    public string UserText() => "This is ordinary user-facing text";
    private void Overloaded(int value) { }
    private void Overloaded(string value) { }
}
internal interface IRealService { }
internal sealed class RealService : IRealService { }
internal sealed class RealCommand { }
'@ | Set-Content -LiteralPath $fixture -Encoding utf8
    $build = & dotnet build $project -c Release --artifacts-path $artifactRoot --nologo --verbosity quiet
    if ($LASTEXITCODE -ne 0) { throw "Roslyn regression build failed: $build" }
    $dlls = @(Get-ChildItem -LiteralPath (Join-Path $artifactRoot 'bin') -Recurse -Filter LlmWiki.RoslynExtractor.dll -File)
    if ($dlls.Count -ne 1) { throw 'Roslyn regression did not publish exactly one extractor assembly.' }
    $json = & dotnet $dlls[0].FullName $fixture
    if ($LASTEXITCODE -ne 0) { throw "Roslyn extractor exited with $LASTEXITCODE." }
    $result = @($json | ConvertFrom-Json)[0]
    $symbolNames = @($result.symbols | ForEach-Object name)
    if ('RealHandler' -notin $symbolNames -or 'IRealService' -notin $symbolNames -or 'FakeComment' -in $symbolNames -or 'FakeStringClass' -in $symbolNames) {
        throw "Roslyn declarations are inaccurate: $($symbolNames -join ', ')."
    }
    $edgeKinds = @($result.edges | ForEach-Object kind)
    foreach ($kind in @('namespace-import', 'type-inheritance', 'mediator-handler', 'mediator-dispatch', 'di-service', 'di-implementation')) {
        if ($kind -notin $edgeKinds) { throw "Roslyn extractor omitted '$kind'." }
    }
    if (@($result.symbols | Where-Object { $_.name -eq 'RealHandler' -and $_.symbolId -match 'global::Fixture.RealHandler' }).Count -ne 1) {
        throw 'Roslyn extractor omitted the fully-qualified declaration identity.'
    }
    if (@($result.edges | Where-Object { $_.kind -eq 'resolved-method-call' -and $_.target -eq 'Overloaded' -and $_.targetId -match 'Overloaded\(int\)' }).Count -ne 1) {
        throw 'Roslyn semantic extraction did not resolve the selected overload.'
    }
    if (@($result.edges | Where-Object { $_.kind -eq 'resolved-type-inheritance' -and $_.target -eq 'IRealService' -and $_.targetId -match 'global::Fixture.IRealService' }).Count -ne 1) {
        throw 'Roslyn semantic extraction did not resolve the implemented interface.'
    }
    if (@($result.edges | Where-Object { $_.kind -eq 'namespace-filter' -and $_.target -eq 'Fixture.Production.Controllers' }).Count -ne 1) {
        throw 'Roslyn extractor omitted a namespace convention filter.'
    }
    if (@($result.edges | Where-Object { $_.kind -eq 'namespace-path-mismatch' -and $_.target -eq 'Fixture' -and $_.targetId -eq 'Fixture.Features.Coverage' }).Count -ne 1) {
        throw 'Roslyn extractor did not identify a namespace/folder mismatch.'
    }
    if (@($result.edges | Where-Object target -eq 'This is ordinary user-facing text').Count -ne 0) {
        throw 'Roslyn extractor classified ordinary text as a qualified code literal.'
    }
    # Two independent targets deliberately declare the same type and method.
    # Both must see the context-only helper, without seeing the other target.
    $shared = Join-Path $fixtureRoot 'Shared.cs'
    Set-Content -LiteralPath $shared -Value 'public static class Shared { public static void Pick(int i) {} }'
    $targets = foreach ($projectName in 'One','Two') {
        $directory = Join-Path $fixtureRoot $projectName
        New-Item -ItemType Directory -Path $directory | Out-Null
        Set-Content -LiteralPath (Join-Path $directory "$projectName.csproj") -Value '<Project Sdk="Microsoft.NET.Sdk" />'
        $target = Join-Path $directory 'Handler.cs'
        Set-Content -LiteralPath $target -Value 'public class Handler { void Local() {} void Run() { Local(); Shared.Pick(1); } }'
        $target
    }
    $payload = @{ paths=$targets; contextPaths=@($shared) + $targets; semantic=$true } | ConvertTo-Json -Compress
    $output = $payload | & dotnet $dlls[0].FullName --stdin
    if ($LASTEXITCODE -ne 0) { throw 'Multi-project Roslyn extraction failed.' }
    $records = @($output | ConvertFrom-Json)
    if ($records.Count -ne 2) { throw 'Expected only the two requested targets.' }
    foreach ($record in $records) {
        $calls = @($record.edges | Where-Object kind -eq 'resolved-method-call' | ForEach-Object target)
        if ('Local' -notin $calls -or 'Pick' -notin $calls) { throw "Missing project or shared context in $($record.path)." }
    }
    $extra = Join-Path $fixtureRoot 'One/Additional.cs'
    Set-Content -LiteralPath $extra -Value 'public class Additional { void Run() { Shared.Pick(2); } }'
    $interleaved = @($targets) + $extra
    $serial = $null
    foreach ($degree in 1,4) {
        $request = @{ paths=$interleaved; contextPaths=@($shared) + $interleaved; semantic=$true; maxConcurrency=$degree }
        $actual = $request | ConvertTo-Json -Compress | & dotnet $dlls[0].FullName --stdin
        if ($LASTEXITCODE -ne 0) { throw 'Interleaved Roslyn extraction failed.' }
        $orderedPaths = @(($actual | ConvertFrom-Json).path)
        $expected = @($targets[0],$extra,$targets[1]) | ForEach-Object { $_.Replace('\','/') }
        if (($orderedPaths -join '|') -cne ($expected -join '|')) { throw 'Roslyn changed the project group order.' }
        if ($degree -eq 1) { $serial = $actual }
        elseif ($actual -cne $serial) { throw 'Parallel semantic groups changed the Roslyn output.' }
    }
    if ($IsWindows) {
        function Invoke-RoslynWorkerRequest([string]$PipeName, [string]$Payload) {
            $pipe = [IO.Pipes.NamedPipeClientStream]::new('.', $PipeName, [IO.Pipes.PipeDirection]::InOut,
                [IO.Pipes.PipeOptions]::Asynchronous -bor [IO.Pipes.PipeOptions]::CurrentUserOnly)
            $deadline = [Threading.CancellationTokenSource]::new(30000)
            try {
                $pipe.Connect(10000)
                $bytes = [Text.Encoding]::UTF8.GetBytes($Payload)
                $header = [BitConverter]::GetBytes($bytes.Length)
                $pipe.Write($header, 0, 4)
                $pipe.Write($bytes, 0, $bytes.Length)
                [void]$pipe.ReadExactlyAsync($header, $deadline.Token).AsTask().GetAwaiter().GetResult()
                $length = [BitConverter]::ToInt32($header, 0)
                if ($length -lt 1 -or $length -gt 1MB) { throw "Unexpected Roslyn fixture response length $length." }
                $response = [byte[]]::new($length)
                [void]$pipe.ReadExactlyAsync($response, $deadline.Token).AsTask().GetAwaiter().GetResult()
                return [Text.Encoding]::UTF8.GetString($response)
            } finally {
                $pipe.Dispose()
                $deadline.Dispose()
            }
        }

        # Change both a target and a context-only overload without changing their size or timestamps.
        $stamp = [IO.File]::GetLastWriteTimeUtc($shared)
        function Set-RoslynWorkerRevision([int]$Revision) {
            $method = @('First', 'Other')[$Revision]
            $type = @('int ', 'long')[$Revision]
            [IO.File]::WriteAllText($targets[0], "public class Handler { void $method() { Shared.Pick(1); } }")
            [IO.File]::WriteAllText($shared, "public static class Shared { public static void Pick($type i) {} public static void Pick(double i) {} }")
            [IO.File]::SetLastWriteTimeUtc($targets[0], $stamp)
            [IO.File]::SetLastWriteTimeUtc($shared, $stamp)
        }

        $payload = @{ paths=@('Two/Handler.cs', 'One/Handler.cs'); contextPaths=@('Shared.cs', 'One/Handler.cs', 'Two/Handler.cs'); semantic=$true } | ConvertTo-Json -Compress
        # Resolve both baselines before starting the short idle timer.
        Push-Location -LiteralPath $fixtureRoot
        try {
            $expected = foreach ($revision in 0, 1) {
                Set-RoslynWorkerRevision $revision
                $json = $payload | & dotnet $dlls[0].FullName --stdin
                $parameter = @('int', 'long')[$revision]
                if ($LASTEXITCODE -ne 0 -or !$json.Contains("Shared.Pick($parameter)")) { throw 'Invalid Roslyn overload baseline.' }
                $json
            }
        } finally { Pop-Location }

        $pipeName = 'fd-roslyn-' + [guid]::NewGuid().ToString('N')
        $start = [Diagnostics.ProcessStartInfo]::new('dotnet')
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.WorkingDirectory = $fixtureRoot
        $start.RedirectStandardOutput = $true
        foreach ($argument in $dlls[0].FullName, '--start-worker', $pipeName, '1000') { $start.ArgumentList.Add($argument) }
        $launcher = [Diagnostics.Process]::Start($start)
        try {
            # The caller must see EOF while the worker is still available.
            $output = $launcher.StandardOutput.ReadToEndAsync()
            if (!$launcher.WaitForExit(10000) -or $launcher.ExitCode -ne 0 -or !$output.Wait(3000)) {
                throw 'Roslyn launcher did not release its output stream.'
            }
            $worker = [Diagnostics.Process]::GetProcessById([int]$output.Result.Trim())
            [void]$worker.Handle
        } finally {
            $launcher.Dispose()
        }
        try {
            foreach ($revision in 0, 1) {
                Set-RoslynWorkerRevision $revision
                $actual = Invoke-RoslynWorkerRequest $pipeName $payload
                if ($actual -cne $expected[$revision]) { throw "Warm Roslyn changed output or returned stale evidence at revision $revision." }
            }
            if (!$worker.WaitForExit(10000) -or $worker.ExitCode -ne 0) { throw 'Roslyn worker failed to exit cleanly after idle expiry.' }
        } finally {
            if (!$worker.HasExited) { $worker.Kill(); [void]$worker.WaitForExit(5000) }
            $worker.Dispose()
        }
    }
    $parallelPaths = @($fixture)
    foreach ($index in 1..12) {
        $path = Join-Path $fixtureDirectory "Concurrent$index.cs"
        [IO.File]::WriteAllText($path, "namespace Fixture; public sealed class Concurrent$index { public int Value => $index; }", [Text.UTF8Encoding]::new($false))
        $parallelPaths += $path
    }
    foreach ($semanticMode in @($false, $true)) {
        $serial = $null
        foreach ($concurrency in @(1,4)) {
            $payload = @{ paths=$parallelPaths; contextPaths=$parallelPaths; semantic=$semanticMode; maxConcurrency=$concurrency } | ConvertTo-Json -Compress
            $output = $payload | & dotnet $dlls[0].FullName --stdin
            if ($LASTEXITCODE -ne 0) { throw 'Parallel Roslyn extraction failed.' }
            if ($null -eq $serial) { $serial = $output } elseif (($serial -join "`n") -cne ($output -join "`n")) {
                throw 'Parallel parsing/extraction changed the complete symbols, typed edges, tokens or file order.'
            }
            $records = @($output | ConvertFrom-Json)
            if ($records.Count -ne $parallelPaths.Count -or (($records.path -join '|') -cne (($parallelPaths | ForEach-Object { $_.Replace('\','/') }) -join '|'))) {
                throw 'Parallel extraction lost a source or reordered its output.'
            }
        }
    }
    Write-Host 'LLM Wiki Roslyn extractor regression passed: syntax-aware declarations and typed relations are accurate.'
} finally {
    $expectedFixtureParent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\','/')
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($fixtureRoot)) -cne $expectedFixtureParent -or [IO.Path]::GetFileName($fixtureRoot) -notmatch '^llm-wiki-roslyn-[a-f0-9]{32}$') { throw 'Unowned Roslyn fixture cleanup.' }
    Remove-Item -LiteralPath $fixtureRoot -Recurse -Force -ErrorAction SilentlyContinue
    $expectedArtifacts = [IO.Path]::GetFullPath((Join-Path $repositoryRoot '.artifacts/llm-wiki/roslyn-regression')).TrimEnd('\','/')
    if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($artifactRoot)) -cne $expectedArtifacts -or [IO.Path]::GetFileName($artifactRoot) -cne [string]$PID) { throw 'Unowned Roslyn artifact cleanup.' }
    if (Test-Path -LiteralPath $artifactRoot) { Remove-Item -LiteralPath $artifactRoot -Recurse -Force }
}
