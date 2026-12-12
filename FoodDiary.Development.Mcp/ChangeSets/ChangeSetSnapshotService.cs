using System.Diagnostics.CodeAnalysis;
using System.Diagnostics;
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Development.Mcp.Diagnostics;
using FoodDiary.Development.Mcp.Infrastructure;
using FoodDiary.Development.Mcp.Protocol;

namespace FoodDiary.Development.Mcp.ChangeSets;

[ExcludeFromCodeCoverage]
public sealed class ChangeSetSnapshotService : IChangeSetSnapshotService, IDisposable {
    private const int MaxConcurrentFileReads = 4;
    private static readonly TimeSpan GitTimeout = TimeSpan.FromSeconds(15);
    private readonly string _repositoryRoot;
    private readonly TimeProvider _timeProvider;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly FileSystemWatcher _watcher;
    private long _generation;
    private long _cachedGeneration = -1;
    private ChangeSetSnapshot? _cached;
    private ConcurrentDictionary<string, byte> _pendingChangedPaths = new(StringComparer.OrdinalIgnoreCase);

    internal ChangeSetSnapshotService(TimeProvider timeProvider, string repositoryRoot) {
        _timeProvider = timeProvider;
        _repositoryRoot = repositoryRoot;
        _watcher = new FileSystemWatcher(_repositoryRoot) {
            IncludeSubdirectories = true,
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName |
                NotifyFilters.LastWrite | NotifyFilters.Size,
            EnableRaisingEvents = true,
        };
        _watcher.Changed += OnChanged;
        _watcher.Created += OnChanged;
        _watcher.Deleted += OnChanged;
        _watcher.Renamed += OnChanged;
        _watcher.Error += OnWatcherError;
    }

    public ChangeSetSnapshotService(TimeProvider timeProvider)
        : this(timeProvider, RepositoryRootResolver.Resolve()) {
    }

    public ChangeSetSnapshotService() : this(TimeProvider.System) {
    }

    public Task<ChangeSetSnapshot> GetAsync(CancellationToken cancellationToken) =>
        GetAsync(relevantPaths: null, cancellationToken);

    public async Task<ChangeSetSnapshot> GetAsync(
        IReadOnlyList<string>? relevantPaths,
        CancellationToken cancellationToken) {
        long generation = Interlocked.Read(ref _generation);
        ChangeSetSnapshot? cached = _cached;
        if (cached is not null &&
            (generation == Interlocked.Read(ref _cachedGeneration) || !HasRelevantPendingChange(relevantPaths)) &&
            await MatchesCurrentHeadAsync(cached, cancellationToken)) {
            return await ProjectToScopeAsync(cached, relevantPaths, cancellationToken);
        }

        await _gate.WaitAsync(cancellationToken);
        try {
            generation = Interlocked.Read(ref _generation);
            if (_cached is not null &&
                (generation == Interlocked.Read(ref _cachedGeneration) || !HasRelevantPendingChange(relevantPaths)) &&
                await MatchesCurrentHeadAsync(_cached, cancellationToken)) {
                return await ProjectToScopeAsync(_cached, relevantPaths, cancellationToken);
            }

            _ = Interlocked.Exchange(
                ref _pendingChangedPaths,
                new ConcurrentDictionary<string, byte>(StringComparer.OrdinalIgnoreCase));
            ChangeSetSnapshot snapshot = await CreateAsync(cancellationToken);
            _cached = snapshot;
            Interlocked.Exchange(ref _cachedGeneration, generation);
            return await ProjectToScopeAsync(snapshot, relevantPaths, cancellationToken);
        } finally {
            _gate.Release();
        }
    }

    public Task<ChangeSetSnapshot> RefreshAsync(CancellationToken cancellationToken) =>
        RefreshAsync(relevantPaths: null, cancellationToken);

    public async Task<ChangeSetSnapshot> RefreshAsync(
        IReadOnlyList<string>? relevantPaths,
        CancellationToken cancellationToken) {
        await _gate.WaitAsync(cancellationToken);
        try {
            long generation = Interlocked.Read(ref _generation);
            if (_cached is not null && relevantPaths is { Count: > 0 } &&
                !HasRelevantPendingChange(relevantPaths) &&
                await MatchesCurrentHeadAsync(_cached, cancellationToken)) {
                return await ProjectToScopeAsync(_cached, relevantPaths, cancellationToken);
            }
            _ = Interlocked.Exchange(
                ref _pendingChangedPaths,
                new ConcurrentDictionary<string, byte>(StringComparer.OrdinalIgnoreCase));
            ChangeSetSnapshot snapshot = await CreateAsync(cancellationToken);
            _cached = snapshot;
            Interlocked.Exchange(ref _cachedGeneration, generation);
            return await ProjectToScopeAsync(snapshot, relevantPaths, cancellationToken);
        } finally {
            _gate.Release();
        }
    }

    public void Dispose() {
        _watcher.Dispose();
        _gate.Dispose();
    }

    private async Task<ChangeSetSnapshot> CreateAsync(CancellationToken cancellationToken) {
        string head = await ServerStatusService.ReadGitHeadAsync(_repositoryRoot, cancellationToken);
        string status = await RunGitAsync(
            // Read-only status must not compete with commits to refresh Git index metadata.
            ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"],
            cancellationToken);
        string[] changedPaths = ParseChangedPaths(status);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        Append(hash, head);
        Append(hash, status);

        await AppendChangedPathsAsync(hash, changedPaths, cancellationToken);

        return new ChangeSetSnapshot(
            head,
            Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant(),
            changedPaths,
            _timeProvider.GetUtcNow());
    }

    private async Task<ChangeSetSnapshot> ProjectToScopeAsync(
        ChangeSetSnapshot snapshot,
        IReadOnlyList<string>? relevantPaths,
        CancellationToken cancellationToken) {
        if (relevantPaths is not { Count: > 0 }) {
            return snapshot;
        }

        string[] changedPaths = [.. snapshot.ChangedPaths.Where(path =>
            IsPathRelevantToScope(path, relevantPaths))];
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        Append(hash, snapshot.GitHead);
        await AppendChangedPathsAsync(hash, changedPaths, cancellationToken);

        return snapshot with {
            Fingerprint = Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant(),
            ChangedPaths = changedPaths,
        };
    }

    private async Task AppendChangedPathsAsync(
        IncrementalHash hash,
        string[] paths,
        CancellationToken cancellationToken) {
        // Hash file contents independently, then fold them in the Node writer's ordinal path order.
        byte[][]? digests = null;
        if (paths.Length > MaxConcurrentFileReads) {
            digests = new byte[paths.Length][];
            ParallelOptions options = new() {
                CancellationToken = cancellationToken,
                MaxDegreeOfParallelism = Math.Min(MaxConcurrentFileReads, Environment.ProcessorCount),
            };
            await Parallel.ForAsync(0, paths.Length, options, async (index, token) =>
                digests[index] = await HashFileAsync(paths[index], token));
        }

        for (int index = 0; index < paths.Length; index++) {
            cancellationToken.ThrowIfCancellationRequested();
            Append(hash, paths[index]);
            hash.AppendData(digests is null
                ? await HashFileAsync(paths[index], cancellationToken)
                : digests[index]);
        }
    }

    private async Task<byte[]> HashFileAsync(string path, CancellationToken cancellationToken) {
        string absolutePath = Path.Combine(_repositoryRoot, path.Replace('/', Path.DirectorySeparatorChar));
        if (!File.Exists(absolutePath)) {
            return "<missing>"u8.ToArray();
        }
        FileStream stream = File.OpenRead(absolutePath);
        await using IAsyncDisposable configuredStream = stream;
        return await SHA256.HashDataAsync(stream, cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private async Task<string> RunGitAsync(
        IReadOnlyList<string> arguments,
        CancellationToken cancellationToken) {
        using Process process = new() {
            StartInfo = new ProcessStartInfo {
                FileName = "git",
                WorkingDirectory = _repositoryRoot,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                UseShellExecute = false,
                CreateNoWindow = true,
            },
        };
        GitProcessEnvironment.ClearLocalRepositoryVariables(process.StartInfo);
        process.StartInfo.ArgumentList.Add("-c");
        process.StartInfo.ArgumentList.Add("core.fsmonitor=false");
        foreach (string argument in arguments) {
            process.StartInfo.ArgumentList.Add(argument);
        }

        process.Start();
        process.StandardInput.Close();
        Task<string> standardOutput = process.StandardOutput.ReadToEndAsync(cancellationToken);
        Task<string> standardError = process.StandardError.ReadToEndAsync(cancellationToken);
        using CancellationTokenSource timeout = new(GitTimeout);
        using var linkedCancellation =
            CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeout.Token);
        try {
            await process.WaitForExitAsync(linkedCancellation.Token);
        } catch (OperationCanceledException) {
            TryKill(process);
            if (timeout.IsCancellationRequested) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.Timeout,
                    $"Git change-set snapshot exceeded {GitTimeout}.");
            }
            throw;
        }

        string output = await standardOutput;
        string error = await standardError;
        if (process.ExitCode != 0) {
            throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.RepositoryNotFound,
                $"Git change-set snapshot failed: {error.Trim()}");
        }

        return output;
    }

    internal static string[] ParseChangedPaths(string porcelain) {
        string[] records = porcelain.Split('\0', StringSplitOptions.RemoveEmptyEntries);
        // Git path identities are case-sensitive, including case-only renames.
        HashSet<string> paths = [with(StringComparer.Ordinal)];
        for (int index = 0; index < records.Length; index++) {
            string record = records[index];
            if (record.Length < 4) {
                continue;
            }

            string status = record[..2];
            string path = record[3..].Replace('\\', '/');
            if ((status[0] is 'R' or 'C' || status[1] is 'R' or 'C') && index + 1 < records.Length) {
                // In porcelain v1 -z output the destination path is first and the source path follows it.
                string sourcePath = records[++index].Replace('\\', '/');
                if (status[0] is 'R' || status[1] is 'R') {
                    // A rename also removes the source from its former scope.
                    // Copies leave the original file unchanged.
                    paths.Add(sourcePath);
                }
            }
            paths.Add(path);
        }

        // Keep the byte-hash order in parity with the Node graph writer.
        return [.. paths.Order(StringComparer.Ordinal)];
    }

    private static void Append(IncrementalHash hash, string value) =>
        hash.AppendData(Encoding.UTF8.GetBytes(value));

    private async Task<bool> MatchesCurrentHeadAsync(
        ChangeSetSnapshot snapshot,
        CancellationToken cancellationToken) =>
        string.Equals(
            snapshot.GitHead,
            await ServerStatusService.ReadGitHeadAsync(_repositoryRoot, cancellationToken),
            StringComparison.Ordinal);

    internal static bool IsSourcePath(string path) =>
        !path.StartsWith(".llm-wiki/generated/", StringComparison.OrdinalIgnoreCase) &&
        !path.StartsWith(".llm-wiki/reviews/", StringComparison.OrdinalIgnoreCase) &&
        !path.StartsWith(".artifacts/", StringComparison.OrdinalIgnoreCase) &&
        !path.Contains("review-receipt", StringComparison.OrdinalIgnoreCase) &&
        !path.Contains("source-impact-review", StringComparison.OrdinalIgnoreCase);

    private void OnChanged(object sender, FileSystemEventArgs args) {
        bool changed = TrackChangedPath(args.FullPath);
        if (args is RenamedEventArgs renamed) {
            changed |= TrackChangedPath(renamed.OldFullPath);
        }
        if (changed) {
            Interlocked.Increment(ref _generation);
        }
    }

    private bool TrackChangedPath(string fullPath) {
        string relativePath = Path.GetRelativePath(_repositoryRoot, fullPath)
            .Replace('\\', '/');
        if (IsIgnoredWatcherPath(relativePath)) {
            return false;
        }

        Volatile.Read(ref _pendingChangedPaths)[relativePath] = 0;
        return true;
    }

    private void OnWatcherError(object sender, ErrorEventArgs args) {
        Volatile.Read(ref _pendingChangedPaths)["*"] = 0;
        Interlocked.Increment(ref _generation);
    }

    private bool HasRelevantPendingChange(IReadOnlyList<string>? relevantPaths) {
        string[] pendingPaths = [.. Volatile.Read(ref _pendingChangedPaths).Keys];
        if (pendingPaths.Length == 0) {
            return false;
        }
        if (relevantPaths is null || relevantPaths.Count == 0) {
            return true;
        }
        return pendingPaths.Any(path => IsPathRelevantToScope(path, relevantPaths));
    }

    internal static bool IsPathRelevantToScope(
        string path,
        IReadOnlyList<string> relevantPaths) {
        string candidate = path.Replace('\\', '/').Trim('/');
        if (candidate is "*" ||
            candidate.Equals(".git/HEAD", StringComparison.OrdinalIgnoreCase) ||
            candidate.Equals(".git/index", StringComparison.OrdinalIgnoreCase)) {
            return true;
        }
        foreach (string relevantPath in relevantPaths) {
            string scope = relevantPath.Replace('\\', '/').Trim('/');
            if (string.IsNullOrWhiteSpace(scope)) {
                continue;
            }
            if (candidate.Equals(scope, StringComparison.OrdinalIgnoreCase) ||
                candidate.StartsWith($"{scope}/", StringComparison.OrdinalIgnoreCase) ||
                scope.StartsWith($"{candidate}/", StringComparison.OrdinalIgnoreCase)) {
                return true;
            }
        }
        return false;
    }

    internal static bool IsIgnoredWatcherPath(string path) {
        string normalized = $"/{path.Replace('\\', '/').Trim('/')}/";
        if (normalized.StartsWith("/.git/", StringComparison.OrdinalIgnoreCase)) {
            return !normalized.Equals("/.git/HEAD/", StringComparison.OrdinalIgnoreCase) &&
                !normalized.Equals("/.git/index/", StringComparison.OrdinalIgnoreCase);
        }

        string[] ignoredSegments = [
            ".artifacts", "bin", "obj", "node_modules", "dist", ".angular",
            "coverage", "TestResults",
        ];
        return ignoredSegments.Any(segment =>
            normalized.Contains($"/{segment}/", StringComparison.OrdinalIgnoreCase));
    }

    [ExcludeFromCodeCoverage]
    private static void TryKill(Process process) {
        try {
            if (!process.HasExited) {
                process.Kill(entireProcessTree: true);
            }
        } catch (InvalidOperationException) {
        }
    }
}
