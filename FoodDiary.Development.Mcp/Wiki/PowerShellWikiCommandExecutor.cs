using System.ComponentModel;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using FoodDiary.Development.Mcp.Diagnostics;
using FoodDiary.Development.Mcp.Infrastructure;
using FoodDiary.Development.Mcp.Protocol;

namespace FoodDiary.Development.Mcp.Wiki;

public sealed class PowerShellWikiCommandExecutor : IWikiCommandExecutor, IDisposable {
    private static readonly TimeSpan CommandTimeout = TimeSpan.FromMinutes(3);
    private const int DefaultMaxOutputCharacters = 8 * 1024 * 1024;
    private static readonly JsonSerializerOptions RequestJsonOptions =
        new(JsonSerializerDefaults.Web);
    private readonly SemaphoreSlim _commandGate;
    private readonly TimeSpan? _standbyLifetime;
    private readonly Lock _standbyLock = new();
    private Process? _standby;
    private readonly TimeProvider _timeProvider = TimeProvider.System;
    private ITimer? _expiration;
    private bool _disposed;
    private const string CheckpointVariable = "FOODDIARY_MCP_IDLE_CHECKPOINT";
    private CancellationTokenSource? _checkpoint;
    private string? _pendingCheckpoint;

    internal int? StandbyProcessId {
        get {
            lock (_standbyLock) { return _standby?.Id; }
        }
    }
    private readonly int _maxOutputCharacters;
    private readonly WikiRuntimeTelemetry _telemetry;

    public PowerShellWikiCommandExecutor()
        : this(new WikiRuntimeTelemetry()) {
    }

    public PowerShellWikiCommandExecutor(WikiRuntimeTelemetry telemetry)
        : this(maxConcurrentCommands: 3, DefaultMaxOutputCharacters, telemetry) {
    }

    // The long-lived MCP host supplies a clock. Standalone evaluations stay on demand.
    public PowerShellWikiCommandExecutor(WikiRuntimeTelemetry telemetry, TimeProvider timeProvider)
        : this(maxConcurrentCommands: 3, DefaultMaxOutputCharacters, telemetry, TimeSpan.FromMinutes(1)) {
        _timeProvider = timeProvider;
    }

    internal PowerShellWikiCommandExecutor(
        int maxConcurrentCommands,
        int maxOutputCharacters,
        WikiRuntimeTelemetry? telemetry = null,
        TimeSpan? standbyLifetime = null) {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxConcurrentCommands, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxOutputCharacters, 1);
        _standbyLifetime = standbyLifetime;
        _commandGate = new SemaphoreSlim(maxConcurrentCommands, maxConcurrentCommands);
        _maxOutputCharacters = maxOutputCharacters;
        _telemetry = telemetry ?? new WikiRuntimeTelemetry();
    }

    [ExcludeFromCodeCoverage]
    public async Task<WikiCommandResult> ExecuteAsync(
        string command,
        IReadOnlyList<string> arguments,
        CancellationToken cancellationToken
    ) {
        string repositoryRoot = RepositoryRootResolver.Resolve();
        string wikiPath = Path.Combine(repositoryRoot, ".llm-wiki", "wiki.ps1");
        string bridgePath = Path.Combine(
            repositoryRoot,
            ".llm-wiki",
            "tools",
            "Invoke-LlmWikiMcpCommand.ps1");
        if (!File.Exists(wikiPath) || !File.Exists(bridgePath)) {
            throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.WikiUnavailable,
                $"Wiki entrypoint or MCP bridge was not found at {wikiPath} and {bridgePath}.");
        }

        var requestStopwatch = Stopwatch.StartNew();
        string requestPath = await WriteRequestAsync(arguments, cancellationToken);
        requestStopwatch.Stop();
        _telemetry.RecordCommandStage(command, "request-serialization", requestStopwatch.Elapsed);

        try {
            _telemetry.CommandQueued();
            var queueStopwatch = Stopwatch.StartNew();
            try {
                await _commandGate.WaitAsync(cancellationToken);
            } catch (OperationCanceledException) {
                queueStopwatch.Stop();
                _telemetry.RecordCommandStage(command, "queue-wait", queueStopwatch.Elapsed);
                _telemetry.CommandQueueCancelled();
                throw;
            }
            queueStopwatch.Stop();
            _telemetry.RecordCommandStage(command, "queue-wait", queueStopwatch.Elapsed);

            _telemetry.CommandStarted();
            var stopwatch = Stopwatch.StartNew();
            try {
                WikiCommandResult result = await ExecuteProcessAsync(
                    command,
                    requestPath,
                    repositoryRoot,
                    wikiPath,
                    bridgePath,
                    cancellationToken);
                if (_standbyLifetime.HasValue && string.Equals(command, "graph-build", StringComparison.Ordinal) &&
                    result.StructuredOutput is JsonElement { ValueKind: JsonValueKind.Object } graph &&
                    graph.TryGetProperty("checkpointRequested", out JsonElement flag) && flag.ValueKind == JsonValueKind.True) {
                    ScheduleCheckpoint(repositoryRoot);
                }
                // Prepare at most one replacement while we still own the finished command's slot.
                if (string.Equals(command, "brief", StringComparison.Ordinal) && _standbyLifetime.HasValue) {
                    PrepareStandby(repositoryRoot, wikiPath, bridgePath);
                }
                stopwatch.Stop();
                _telemetry.CommandCompleted(command, stopwatch.Elapsed);
                return result;
            } catch (DevelopmentMcpException exception) {
                _telemetry.CommandFailed(
                    cancelled: false,
                    timedOut: string.Equals(
                        exception.ErrorCode,
                        DevelopmentMcpErrorCodes.Timeout,
                        StringComparison.Ordinal));
                throw;
            } catch (OperationCanceledException) {
                _telemetry.CommandFailed(cancelled: true, timedOut: false);
                throw;
            } catch {
                _telemetry.CommandFailed(cancelled: false, timedOut: false);
                throw;
            } finally {
                _commandGate.Release();
            }
        } finally {
            TryDelete(requestPath);
        }
    }

    // No repository code is loaded until the caller supplies the one-shot request.
    private Process StartShell(string repositoryRoot, string wikiPath, string bridgePath) {
        Process process = new() {
            StartInfo = new ProcessStartInfo {
                FileName = "pwsh",
                WorkingDirectory = repositoryRoot,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardInputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            },
        };
        GitProcessEnvironment.ClearLocalRepositoryVariables(process.StartInfo);
        if (_standbyLifetime.HasValue) { process.StartInfo.Environment[CheckpointVariable] = "1"; } else { process.StartInfo.Environment.Remove(CheckpointVariable); }

        process.StartInfo.ArgumentList.Add("-NoLogo");
        process.StartInfo.ArgumentList.Add("-NoProfile");
        process.StartInfo.ArgumentList.Add("-NonInteractive");
        process.StartInfo.ArgumentList.Add("-ExecutionPolicy");
        process.StartInfo.ArgumentList.Add("Bypass");
        process.StartInfo.ArgumentList.Add("-Command");
        process.StartInfo.ArgumentList.Add(
            "[Console]::InputEncoding=[Text.UTF8Encoding]::new($false);" +
            "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);" +
            "$OutputEncoding=[Text.UTF8Encoding]::new($false);" +
            // Load the JSON cmdlet before waiting, without executing any caller input.
            "$null=ConvertFrom-Json '{}';" +
            "$line=[Console]::ReadLine();if($null -eq $line){exit 0};" +
            "$request=ConvertFrom-Json -InputObject $line;" +
            "& $env:FOODDIARY_WIKI_MCP_BRIDGE -Command $request.command " +
            "-RequestFile $request.requestPath -WikiPath $env:FOODDIARY_WIKI_PATH");
        process.StartInfo.Environment["FOODDIARY_WIKI_MCP_BRIDGE"] = bridgePath;
        process.StartInfo.Environment["FOODDIARY_WIKI_PATH"] = wikiPath;
        try {
            if (!process.Start()) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.WikiCommandFailed,
                    "The wiki command process could not be started.");
            }
            return process;
        } catch {
            process.Dispose();
            throw;
        }
    }

    // One worker per host. New requests during the delay reset the quiet period.
    // Requests during a checkpoint queue only one follow-up after it finishes.
    private void ScheduleCheckpoint(string root) {
        lock (_standbyLock) {
            if (_disposed) { return; }
            if (_checkpoint is not null) {
                _pendingCheckpoint = root;
                return;
            }
            _checkpoint = new CancellationTokenSource();
            _ = CheckpointAsync(root, _checkpoint.Token);
        }
    }

    private async Task CheckpointAsync(string root, CancellationToken shutdown) {
        try {
            await Task.Delay(TimeSpan.FromSeconds(1), _timeProvider, shutdown).ConfigureAwait(false);
            lock (_standbyLock) {
                if (_disposed || _pendingCheckpoint is not null) { return; }
            }
            ProcessStartInfo start = new("node") {
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            GitProcessEnvironment.ClearLocalRepositoryVariables(start);
            start.ArgumentList.Add(Path.Combine(root, ".llm-wiki", "tools", "code-graph-checkpoint.mjs"));
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(shutdown);
            timeout.CancelAfter(TimeSpan.FromSeconds(90));
            using var process = Process.Start(start);
            if (process is null) { return; }
            await using CancellationTokenRegistration stop = timeout.Token.Register(() => TryKill(process));
            try {
                process.StandardInput.Close();
                await Task.WhenAll(
                    process.StandardOutput.BaseStream.CopyToAsync(Stream.Null, timeout.Token),
                    process.StandardError.BaseStream.CopyToAsync(Stream.Null, timeout.Token),
                    process.WaitForExitAsync(timeout.Token)).WaitAsync(timeout.Token).ConfigureAwait(false);
            } finally {
                TryKill(process);
            }
        } catch (Exception exception) when (exception is Win32Exception or IOException or InvalidOperationException
            or OperationCanceledException or UnauthorizedAccessException) {
            // Maintenance is optional. SQLite retains committed changes in the WAL.
        } finally {
            lock (_standbyLock) {
                _checkpoint?.Dispose();
                _checkpoint = null;
                if (_pendingCheckpoint is { } pending) {
                    _pendingCheckpoint = null;
                    ScheduleCheckpoint(pending);
                }
            }
        }
    }

    private void PrepareStandby(string repositoryRoot, string wikiPath, string bridgePath) {
        lock (_standbyLock) {
            if (_disposed || _standby is not null || _standbyLifetime is not { } lifetime) { return; }
            try {
                _standby = StartShell(repositoryRoot, wikiPath, bridgePath);
                _expiration = _timeProvider.CreateTimer(Expire, _standby, lifetime, Timeout.InfiniteTimeSpan);
            } catch (Exception exception) when (exception is Win32Exception or InvalidOperationException
                or IOException or DevelopmentMcpException) {
                // A speculative launch must not turn a completed request into an error.
                ReleaseStandby();
            }
        }
    }

    private Process TakeShell(string repositoryRoot, string wikiPath, string bridgePath) {
        lock (_standbyLock) {
            ObjectDisposedException.ThrowIf(_disposed, this);
            if (_standby is { HasExited: false } shell &&
                string.Equals(shell.StartInfo.WorkingDirectory, repositoryRoot, StringComparison.Ordinal)) {
                _expiration?.Dispose();
                _expiration = null;
                _standby = null;
                return shell;
            }
            ReleaseStandby();
        }
        return StartShell(repositoryRoot, wikiPath, bridgePath);
    }

    private void Expire(object? state) {
        lock (_standbyLock) {
            if (ReferenceEquals(state, _standby)) { ReleaseStandby(); }
        }
    }

    private void ReleaseStandby() {
        _expiration?.Dispose();
        _expiration = null;
        if (_standby is not null) {
            TryKill(_standby);
            _standby.Dispose();
            _standby = null;
        }
    }

    public void Dispose() {
        lock (_standbyLock) {
            _disposed = true;
            _checkpoint?.Cancel();
            ReleaseStandby();
        }
    }

    [ExcludeFromCodeCoverage]
    private async Task<WikiCommandResult> ExecuteProcessAsync(
        string command,
        string requestPath,
        string repositoryRoot,
        string wikiPath,
        string bridgePath,
        CancellationToken cancellationToken) {
        var processStopwatch = Stopwatch.StartNew();
        using Process process = TakeShell(repositoryRoot, wikiPath, bridgePath);
        Task<string> standardOutput;
        Task<string> standardError;
        try {
            standardOutput = ReadProcessOutputAsync(process, process.StandardOutput, "standard output", cancellationToken);
            standardError = ReadProcessOutputAsync(process, process.StandardError, "standard error", cancellationToken);
            Task processExit = process.WaitForExitAsync(CancellationToken.None);
            using CancellationTokenSource timeout = new(CommandTimeout);
            using var linkedCancellation =
                CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeout.Token);

            try {
                linkedCancellation.Token.ThrowIfCancellationRequested();
                string request = JsonSerializer.Serialize(new { command, requestPath }, RequestJsonOptions);
                await process.StandardInput.WriteLineAsync(request.AsMemory(), linkedCancellation.Token);
                process.StandardInput.Close();
                await Task.WhenAll(processExit, standardOutput, standardError)
                    .WaitAsync(linkedCancellation.Token);
            } catch (Exception exception) when (timeout.IsCancellationRequested &&
                exception is OperationCanceledException or IOException) {
                TryKill(process);
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.Timeout,
                    $"Wiki command '{command}' exceeded {CommandTimeout}.");
            } catch (IOException exception) {
                TryKill(process);
                cancellationToken.ThrowIfCancellationRequested();
                // The shell may already have accepted the request. Never replay it.
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.WikiCommandFailed,
                    $"The PowerShell pipe closed while executing '{command}'.", exception);
            } catch {
                TryKill(process);
                throw;
            }
        } finally {
            processStopwatch.Stop();
            _telemetry.RecordCommandStage(command, "process-round-trip", processStopwatch.Elapsed);
        }

        string output = await standardOutput;
        string error = await standardError;
        if (process.ExitCode != 0) {
            if (error.Contains("WIKI_SNAPSHOT_CHANGED:", StringComparison.Ordinal)) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.SnapshotChanged,
                    "The worktree changed during graph refresh. Retry when source edits have settled.");
            }
            throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.WikiCommandFailed,
                $"Wiki command '{command}' failed with exit code " +
                $"{process.ExitCode.ToString(CultureInfo.InvariantCulture)}: {error.Trim()}");
        }

        var resultStopwatch = Stopwatch.StartNew();
        try {
            string gitHead = await ServerStatusService
                .ReadGitHeadAsync(repositoryRoot, cancellationToken);
            return WikiOutputParser.Parse(command, output.Trim(), repositoryRoot, gitHead);
        } finally {
            resultStopwatch.Stop();
            _telemetry.RecordCommandStage(command, "result-processing", resultStopwatch.Elapsed);
        }
    }

    private static async Task<string> WriteRequestAsync(
        IReadOnlyList<string> arguments,
        CancellationToken cancellationToken) {
        Dictionary<string, List<object>> grouped = [with(StringComparer.OrdinalIgnoreCase)];
        for (int index = 0; index < arguments.Count;) {
            string name = arguments[index].TrimStart('-');
            bool isSwitch = index + 1 >= arguments.Count || arguments[index + 1] is ['-', ..];
            object value = isSwitch ? true : arguments[index + 1];
            if (!grouped.TryGetValue(name, out List<object>? values)) {
                values = [];
                grouped[name] = values;
            }
            values.Add(value);
            index += isSwitch ? 1 : 2;
        }

        var requestArguments = grouped.ToDictionary(
            pair => pair.Key,
            pair => pair.Value.Count == 1 ? (object)pair.Value[0] : pair.Value.ToArray(),
            StringComparer.OrdinalIgnoreCase);
        WikiCommandRequest request = new(1, requestArguments);
        string directory = Path.Combine(Path.GetTempPath(), "fooddiary-development-mcp", "requests");
        Directory.CreateDirectory(directory);
        string requestPath = Path.Combine(directory, $"{Guid.NewGuid():N}.json");
        await File.WriteAllTextAsync(
            requestPath,
            JsonSerializer.Serialize(request, RequestJsonOptions),
            cancellationToken);
        return requestPath;
    }

    private async Task<string> ReadProcessOutputAsync(
        Process process, TextReader reader, string streamName, CancellationToken cancellationToken) {
        try {
            return await ReadBoundedAsync(reader, streamName, cancellationToken);
        } catch (Exception exception) when (exception is DevelopmentMcpException or IOException) {
            // A writer can fill the pipe after a bounded reader stops. Do not wait for its exit first.
            TryKill(process);
            throw;
        }
    }

    private async Task<string> ReadBoundedAsync(
        TextReader reader,
        string streamName,
        CancellationToken cancellationToken) {
        char[] buffer = new char[8192];
        StringBuilder output = new();
        while (true) {
            int read = await reader.ReadAsync(buffer, cancellationToken);
            if (read == 0) {
                return output.ToString();
            }
            if (output.Length + read > _maxOutputCharacters) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.WikiCommandFailed,
                    $"Wiki command {streamName} exceeded " +
                    $"{_maxOutputCharacters.ToString(CultureInfo.InvariantCulture)} characters.");
            }
            output.Append(buffer, 0, read);
        }
    }

    [ExcludeFromCodeCoverage]
    private static void TryDelete(string path) {
        try {
            File.Delete(path);
        } catch (IOException) {
        } catch (UnauthorizedAccessException) {
        }
    }

    [ExcludeFromCodeCoverage]
    private static void TryKill(Process process) {
        try {
            if (!process.HasExited) {
                process.Kill(entireProcessTree: true);
                // Give the owned child a bounded chance to exit before the slot is reused.
                process.WaitForExit(milliseconds: 1000);
            }
        } catch (InvalidOperationException) {
        } catch (Win32Exception) {
        }
    }
}
