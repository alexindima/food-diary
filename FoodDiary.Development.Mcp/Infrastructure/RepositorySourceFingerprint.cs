using System.Diagnostics.CodeAnalysis;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Development.Mcp.ChangeSets;
using FoodDiary.Development.Mcp.Protocol;

namespace FoodDiary.Development.Mcp.Infrastructure;

[ExcludeFromCodeCoverage]
internal static class RepositorySourceFingerprint {
    private static readonly TimeSpan GitTimeout = TimeSpan.FromSeconds(30);
    private const int MaxHashWorkers = 6;
    private const int MinimumBatchSize = 512;

    public static async Task<string> ComputeAsync(
        string repositoryRoot,
        CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        // With -t a deleted tracked file has both a cached entry and an R entry.
        // Remove exact names before the receipt's case-insensitive deduplication.
        string inventory = await RunGitAsync(
            repositoryRoot,
            ["-c", "core.fsmonitor=false", "ls-files", "-tcdo", "--exclude-standard", "-z"],
            input: null,
            cancellationToken);
        List<string> sources = [];
        HashSet<string> deleted = [with(StringComparer.Ordinal)];
        foreach (string entry in inventory.Split('\0', StringSplitOptions.RemoveEmptyEntries)) {
            string path = entry[2..].Replace('\\', '/');
            if (entry[0] == 'R') {
                deleted.Add(path);
            } else if (ChangeSetSnapshotService.IsSourcePath(path)) {
                sources.Add(path);
            }
        }
        string[] paths = [.. sources.Where(path => !deleted.Contains(path))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Order(StringComparer.OrdinalIgnoreCase)];
        // The Wiki receipt hashes current file contents with Git clean filters.
        // Index OIDs alone miss edits with restored timestamps or changed attributes.
        int batchSize = Math.Max(MinimumBatchSize, (paths.Length + MaxHashWorkers - 1) / MaxHashWorkers);
        string[] hashes = new string[paths.Length];
        ParallelOptions options = new() {
            CancellationToken = cancellationToken,
            MaxDegreeOfParallelism = MaxHashWorkers,
        };
        await Parallel.ForAsync(0, (paths.Length + batchSize - 1) / batchSize, options, async (batch, token) => {
            int offset = batch * batchSize;
            int count = Math.Min(batchSize, paths.Length - offset);
            string output = await RunGitAsync(
                repositoryRoot,
                ["hash-object", "--stdin-paths"],
                string.Join('\n', paths, offset, count),
                token);
            string[] batchHashes = output.Split(
                ['\r', '\n'],
                StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (batchHashes.Length != count) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.RepositoryNotFound,
                    FormattableString.Invariant($"Git hashed {batchHashes.Length} source files for {count} repository paths."));
            }
            batchHashes.CopyTo(hashes, offset);
        });

        using var fingerprint = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        for (int index = 0; index < paths.Length; index++) {
            fingerprint.AppendData(Encoding.UTF8.GetBytes($"{paths[index]}:{hashes[index]}\n"));
        }
        return Convert.ToHexString(fingerprint.GetHashAndReset()).ToLowerInvariant();
    }

    [ExcludeFromCodeCoverage]
    private static async Task<string> RunGitAsync(
        string repositoryRoot,
        IReadOnlyList<string> arguments,
        string? input,
        CancellationToken cancellationToken) {
        using Process process = new() {
            StartInfo = new ProcessStartInfo {
                FileName = "git",
                WorkingDirectory = repositoryRoot,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardInputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false),
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                UseShellExecute = false,
                CreateNoWindow = true,
            },
        };
        GitProcessEnvironment.ClearLocalRepositoryVariables(process.StartInfo);
        foreach (string argument in arguments) {
            process.StartInfo.ArgumentList.Add(argument);
        }
        process.Start();
        using CancellationTokenSource timeout = new(GitTimeout);
        using var linkedCancellation = CancellationTokenSource.CreateLinkedTokenSource(
            cancellationToken,
            timeout.Token);
        try {
            Task<string> outputTask = DrainAsync(process.StandardOutput, linkedCancellation.Token);
            Task<string> errorTask = DrainAsync(process.StandardError, linkedCancellation.Token);
            if (input is not null) {
                await process.StandardInput.WriteLineAsync(input.AsMemory(), linkedCancellation.Token);
            }
            process.StandardInput.Close();
            await process.WaitForExitAsync(linkedCancellation.Token);
            string output = await outputTask.WaitAsync(linkedCancellation.Token);
            string error = await errorTask.WaitAsync(linkedCancellation.Token);
            if (process.ExitCode != 0) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.RepositoryNotFound,
                    $"Repository source fingerprint failed: {error.Trim()}");
            }
            return output;
        } catch (OperationCanceledException) {
            TryKill(process);
            if (timeout.IsCancellationRequested) {
                throw new DevelopmentMcpException(
                    DevelopmentMcpErrorCodes.Timeout,
                    $"Repository source fingerprint exceeded {GitTimeout}.");
            }
            throw;
        } catch {
            TryKill(process);
            throw;
        }
    }

    // Windows redirects processes through synchronous pipes. Blocking the pool
    // with reads can starve the stdin writers when several batches run at once.
    private static Task<string> DrainAsync(StreamReader reader, CancellationToken cancellationToken) =>
        OperatingSystem.IsWindows()
            ? Task.Factory.StartNew(reader.ReadToEnd, cancellationToken, TaskCreationOptions.LongRunning, TaskScheduler.Default)
            : reader.ReadToEndAsync(cancellationToken);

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
