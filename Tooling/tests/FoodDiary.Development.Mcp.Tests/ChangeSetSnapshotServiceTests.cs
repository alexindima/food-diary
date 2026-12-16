using FoodDiary.Development.Mcp.Infrastructure;
using NSubstitute;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
public sealed class ChangeSetSnapshotServiceTests {
    [Fact]
    public void DefaultConstructor_UsesResolvedRepositoryAndDisposes() {
        using var service = new ChangeSetSnapshotService();

        Assert.NotNull(service);
    }

    [Theory]
    [InlineData("R  new/path.cs\0old/path.cs\0", "new/path.cs", "old/path.cs")]
    [InlineData(" R new/path.cs\0old/path.cs\0", "new/path.cs", "old/path.cs")]
    [InlineData("C  copied/path.cs\0source/path.cs\0", "copied/path.cs", null)]
    public void ParseChangedPaths_UsesBothRenameEndpointsAndOnlyCopyDestination(
        string porcelain,
        string expectedPath,
        string? expectedSourcePath) {
        string[] result = ChangeSetSnapshotService.ParseChangedPaths(porcelain);

        Assert.Equal(expectedSourcePath is null ? [expectedPath] : [expectedPath, expectedSourcePath], result);
    }

    [Fact]
    public void ParseChangedPaths_PreservesOrdinaryDeletesAndUnicodePaths() {
        const string porcelain = " D deleted.cs\0?? каталог/новый файл.cs\0";

        string[] result = ChangeSetSnapshotService.ParseChangedPaths(porcelain);

        Assert.Equal(["deleted.cs", "каталог/новый файл.cs"], result);
    }

    [Fact]
    public void ParseChangedPaths_PreservesCaseSensitiveGitNamesAndCanonicalHashOrder() {
        const string porcelain = "?? Scoped/alpha.cs\0?? Scoped/_z.cs\0?? Scoped/Alpha.cs\0";

        string[] result = ChangeSetSnapshotService.ParseChangedPaths(porcelain);

        Assert.Equal(["Scoped/Alpha.cs", "Scoped/_z.cs", "Scoped/alpha.cs"], result);
    }

    [Theory]
    [InlineData("node_modules/package/index.js")]
    [InlineData("project/bin/output.dll")]
    [InlineData("dist/app.js")]
    [InlineData(".angular/cache/item")]
    [InlineData("TestResults/result.xml")]
    public void IsIgnoredWatcherPath_ExcludesGeneratedAndDependencyTrees(string path) {
        Assert.True(ChangeSetSnapshotService.IsIgnoredWatcherPath(path));
    }

    [Theory]
    [InlineData("Shared/FoodDiary.Mediator/IMediator.cs", "Shared/FoodDiary.Mediator", true)]
    [InlineData("Shared/FoodDiary.Mediator", "Shared/FoodDiary.Mediator/IMediator.cs", true)]
    [InlineData("FoodDiary.Web.Client/src/app/app.ts", "Shared/FoodDiary.Mediator", false)]
    [InlineData(".llm-wiki/generated/code-graph.sqlite", "Shared/FoodDiary.Mediator", false)]
    [InlineData(".llm-wiki/tools/wiki-tool.ps1", ".llm-wiki", true)]
    public void IsPathRelevantToScope_SeparatesUnrelatedChanges(
        string path,
        string scope,
        bool expected) {
        Assert.Equal(
            expected,
            ChangeSetSnapshotService.IsPathRelevantToScope(path, [scope]));
    }

    [Theory]
    [InlineData("*", "anything")]
    [InlineData(".git/HEAD", "anything")]
    [InlineData(".git/index", "anything")]
    [InlineData("Folder/File.cs", " ")]
    public void IsPathRelevantToScope_CoversGlobalAndEmptyScopes(string path, string scope) {
        bool expected = !string.IsNullOrWhiteSpace(scope) ||
            path.StartsWith(".git/", StringComparison.Ordinal) ||
            string.Equals(path, "*", StringComparison.Ordinal);

        Assert.Equal(expected, ChangeSetSnapshotService.IsPathRelevantToScope(path, [scope]));
    }

    [Fact]
    public void WatcherError_InvalidatesCachedGeneration() {
        string repositoryRoot = Path.Combine(Path.GetTempPath(), $"fooddiary-snapshot-watcher-{Guid.NewGuid():N}");
        Directory.CreateDirectory(repositoryRoot);
        try {
            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);
            MethodInfo method = typeof(ChangeSetSnapshotService).GetMethod(
                "OnWatcherError",
                BindingFlags.Instance | BindingFlags.NonPublic)!;

            method.Invoke(service, [service, new ErrorEventArgs(new IOException("watcher failed"))]);

            FieldInfo generation = typeof(ChangeSetSnapshotService).GetField(
                "_generation",
                BindingFlags.Instance | BindingFlags.NonPublic)!;
            Assert.Equal(1L, generation.GetValue(service));
        } finally {
            Directory.Delete(repositoryRoot, recursive: true);
        }
    }

    [Fact]
    public async Task GetAsync_WhenGitStatusFails_ThrowsRepositoryError() {
        string repositoryRoot = Path.Combine(Path.GetTempPath(), $"fooddiary-snapshot-invalid-{Guid.NewGuid():N}");
        Directory.CreateDirectory(Path.Combine(repositoryRoot, ".git"));
        await File.WriteAllTextAsync(Path.Combine(repositoryRoot, ".git", "HEAD"), "detached-head");
        try {
            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);

            DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
                service.GetAsync(CancellationToken.None));

            Assert.Equal(DevelopmentMcpErrorCodes.RepositoryNotFound, exception.ErrorCode);
        } finally {
            Directory.Delete(repositoryRoot, recursive: true);
        }
    }

    [Fact]
    public async Task RefreshAsync_SharesOnlyFullRequestsQueuedBeforeTheScanStarts() {
        await WithSnapshotServiceAsync(async (_, service, clock, token) => {
            int scans = 0;
            Task<ChangeSetSnapshot>? second = null, sameBatch = null, later = null, cancelled = null;
            using CancellationTokenSource waiter = new();
            // The clock is sampled after Git and content hashing, with the gate
            // still held. Queue requests at that boundary without timing races.
            clock.GetUtcNow().Returns(_ => {
                switch (++scans) {
                    case 1:
                        second = service.RefreshAsync(token);
                        cancelled = service.RefreshAsync(waiter.Token);
                        sameBatch = service.RefreshAsync([], token);
                        waiter.Cancel();
                        break;
                    case 2:
                        later = service.RefreshAsync(token);
                        break;
                }
                return DateTimeOffset.UnixEpoch.AddSeconds(scans);
            });

            ChangeSetSnapshot first = await service.RefreshAsync(token);
            ChangeSetSnapshot next = await second!;
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cancelled!);
            ChangeSetSnapshot shared = await sameBatch!;
            ChangeSetSnapshot following = await later!;
            ChangeSetSnapshot sequential = await service.RefreshAsync([], token);
            Assert.Multiple(
                () => Assert.NotSame(first, next),
                () => Assert.Same(next, shared),
                () => Assert.NotSame(next, following),
                () => Assert.NotSame(following, sequential),
                () => Assert.Equal(4, scans));
        });
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RefreshAsync_QueuedWaiterRechecksWatcherAndHead(bool switchHead) {
        await WithSnapshotServiceAsync(async (root, service, clock, token) => {
            string original = (await RunGitAsync(root, "rev-parse", "HEAD")).Trim();
            if (switchHead) {
                await CommitEmptyAsync(root);
            }
            int scans = 0;
            Task<ChangeSetSnapshot>? owner = null, waiter = null;
            clock.GetUtcNow().Returns(_ => {
                if (++scans == 1) {
                    owner = service.RefreshAsync(token);
                    waiter = service.RefreshAsync(token);
                } else if (scans == 2) {
                    if (switchHead) {
                        File.WriteAllText(Path.Combine(root, ".git", "HEAD"), original + "\n");
                    } else {
                        File.WriteAllText(Path.Combine(root, "added.cs"), "after scan");
                        InvalidateWatcher(service);
                    }
                }
                return DateTimeOffset.UnixEpoch.AddSeconds(scans);
            });

            await service.RefreshAsync(token);
            ChangeSetSnapshot before = await owner!;
            ChangeSetSnapshot after = await waiter!;
            Assert.Multiple(
                () => Assert.Equal(3, scans),
                () => Assert.NotEqual(before.Fingerprint, after.Fingerprint, StringComparer.Ordinal),
                () => Assert.Equal(original, after.GitHead),
                () => Assert.Equal(switchHead ? [] : new[] { "added.cs" }, after.ChangedPaths));
        });
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetAsync_ScopedReaderCannotReuseInvalidatedSnapshotDuringFailedRefresh(bool cancel) {
        await WithSnapshotServiceAsync(async (root, service, clock, token) => {
            using var owner = CancellationTokenSource.CreateLinkedTokenSource(token);
            int scans = 0;
            Task<ChangeSetSnapshot>? reader = null;
            clock.GetUtcNow().Returns(_ => {
                if (++scans == 2) {
                    reader = service.GetAsync(["added.cs"], token);
                    if (!cancel) {
                        throw new IOException("Snapshot capture failed.");
                    }
                    owner.Cancel();
                }
                return DateTimeOffset.UnixEpoch.AddSeconds(scans);
            });

            ChangeSetSnapshot original = await service.GetAsync(token);
            Assert.Empty(original.ChangedPaths);
            await File.WriteAllTextAsync(Path.Combine(root, "added.cs"), "changed", token);
            InvalidateWatcher(service);
            if (cancel) {
                await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.RefreshAsync(owner.Token));
            } else {
                await Assert.ThrowsAsync<IOException>(() => service.RefreshAsync(owner.Token));
            }
            ChangeSetSnapshot scoped = await reader!;
            ChangeSetSnapshot current = await service.GetAsync(token);
            Assert.Multiple(
                () => Assert.Equal(3, scans),
                () => Assert.Equal(["added.cs"], scoped.ChangedPaths),
                () => Assert.Equal(scoped.ChangedPaths, current.ChangedPaths),
                () => Assert.NotEqual(original.Fingerprint, current.Fingerprint, StringComparer.Ordinal));
        });
    }

    private static void InvalidateWatcher(ChangeSetSnapshotService service) =>
        typeof(ChangeSetSnapshotService).GetMethod("OnWatcherError", BindingFlags.Instance | BindingFlags.NonPublic)!
            .Invoke(service, [service, new ErrorEventArgs(new IOException("watcher overflow"))]);

    private static Task<string> CommitEmptyAsync(string root) =>
        RunGitAsync(root, "-c", "user.name=Snapshot Test", "-c", "user.email=snapshot@example.invalid",
            "commit", "--allow-empty", "--quiet", "-m", "snapshot");

    private static async Task WithSnapshotServiceAsync(
        Func<string, ChangeSetSnapshotService, TimeProvider, CancellationToken, Task> check) {
        string root = Directory.CreateTempSubdirectory("snapshot-queue-").FullName;
        try {
            await RunGitAsync(root, "init", "--quiet");
            await CommitEmptyAsync(root);
            TimeProvider clock = Substitute.For<TimeProvider>();
            using var service = new ChangeSetSnapshotService(clock, root);
            // Deliver watcher changes explicitly so HEAD and generation checks are independent.
            var watcher = (FileSystemWatcher)typeof(ChangeSetSnapshotService)
                .GetField("_watcher", BindingFlags.Instance | BindingFlags.NonPublic)!.GetValue(service)!;
            watcher.EnableRaisingEvents = false;
            using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(30));
            await check(root, service, clock, timeout.Token);
        } finally {
            foreach (string path in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public async Task GetAsync_RevalidatesHeadWhenBranchReferenceChangesOutsideWatcherRoot() {
        string repositoryRoot = Path.Combine(
            Path.GetTempPath(),
            $"fooddiary-snapshot-{Guid.NewGuid():N}");
        Directory.CreateDirectory(repositoryRoot);
        try {
            await RunGitAsync(repositoryRoot, "init", "--quiet");
            await RunGitAsync(repositoryRoot, "config", "user.email", "snapshot@example.invalid");
            await RunGitAsync(repositoryRoot, "config", "user.name", "Snapshot Test");
            await File.WriteAllTextAsync(Path.Combine(repositoryRoot, "source.txt"), "one");
            await RunGitAsync(repositoryRoot, "add", "source.txt");
            await RunGitAsync(repositoryRoot, "commit", "--quiet", "-m", "first");
            string firstHead = (await RunGitAsync(repositoryRoot, "rev-parse", "HEAD")).Trim();
            string branch = (await RunGitAsync(repositoryRoot, "symbolic-ref", "--short", "HEAD")).Trim();
            await File.WriteAllTextAsync(Path.Combine(repositoryRoot, "source.txt"), "two");
            await RunGitAsync(repositoryRoot, "add", "source.txt");
            await RunGitAsync(repositoryRoot, "commit", "--quiet", "-m", "second");

            using (ChangeSetSnapshotService service = new(TimeProvider.System, repositoryRoot)) {
                ChangeSetSnapshot initial = await service.GetAsync(CancellationToken.None);
                await RunGitAsync(repositoryRoot, "update-ref", $"refs/heads/{branch}", firstHead);

                ChangeSetSnapshot refreshed = await service.GetAsync(CancellationToken.None);

                Assert.False(string.Equals(initial.GitHead, refreshed.GitHead, StringComparison.Ordinal));
                Assert.Equal(firstHead, refreshed.GitHead, ignoreCase: false);
            }
        } finally {
            foreach (string path in Directory.EnumerateFiles(repositoryRoot, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(repositoryRoot, recursive: true);
        }
    }

    [Fact]
    public async Task GetAsync_WithScope_ProjectsExistingAndDeletedChanges() {
        string repositoryRoot = Path.Combine(
            Path.GetTempPath(),
            $"fooddiary-snapshot-scope-{Guid.NewGuid():N}");
        string scopedDirectory = Path.Combine(repositoryRoot, "Scoped");
        string unrelatedDirectory = Path.Combine(repositoryRoot, "Unrelated");
        Directory.CreateDirectory(scopedDirectory);
        Directory.CreateDirectory(unrelatedDirectory);
        try {
            await RunGitAsync(repositoryRoot, "init", "--quiet");
            await RunGitAsync(repositoryRoot, "config", "user.email", "snapshot@example.invalid");
            await RunGitAsync(repositoryRoot, "config", "user.name", "Snapshot Test");
            await File.WriteAllTextAsync(Path.Combine(scopedDirectory, "existing.cs"), "one");
            await File.WriteAllTextAsync(Path.Combine(scopedDirectory, "deleted.cs"), "delete me");
            await File.WriteAllTextAsync(Path.Combine(unrelatedDirectory, "other.cs"), "other");
            await RunGitAsync(repositoryRoot, "add", ".");
            await RunGitAsync(repositoryRoot, "commit", "--quiet", "-m", "baseline");
            await File.WriteAllTextAsync(Path.Combine(scopedDirectory, "existing.cs"), "two");
            File.Delete(Path.Combine(scopedDirectory, "deleted.cs"));
            await File.WriteAllTextAsync(Path.Combine(unrelatedDirectory, "other.cs"), "changed");

            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);
            ChangeSetSnapshot snapshot = await service.GetAsync(["Scoped"], CancellationToken.None);
            ChangeSetSnapshot refreshed = await service.RefreshAsync(CancellationToken.None);

            Assert.Equal(["Scoped/deleted.cs", "Scoped/existing.cs"], snapshot.ChangedPaths);
            Assert.Equal(
                ["Scoped/deleted.cs", "Scoped/existing.cs", "Unrelated/other.cs"],
                refreshed.ChangedPaths);
        } finally {
            foreach (string path in Directory.EnumerateFiles(repositoryRoot, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(repositoryRoot, recursive: true);
        }
    }

    [Fact]
    public async Task GetAsync_WhenTrackedFileMovesOutOfScope_ReportsSourceDeletion() {
        string repositoryRoot = Path.Combine(Path.GetTempPath(), $"fooddiary-snapshot-rename-{Guid.NewGuid():N}");
        string resolvedRoot = Path.GetFullPath(repositoryRoot);
        if (!string.Equals(Path.GetDirectoryName(resolvedRoot), Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.Ordinal) ||
            !Path.GetFileName(resolvedRoot).StartsWith("fooddiary-snapshot-rename-", StringComparison.Ordinal)) {
            throw new InvalidOperationException("Unsafe snapshot fixture path.");
        }
        Directory.CreateDirectory(Path.Combine(repositoryRoot, "Scoped"));
        Directory.CreateDirectory(Path.Combine(repositoryRoot, "Unrelated"));
        try {
            await RunGitAsync(repositoryRoot, "init", "--quiet");
            await RunGitAsync(repositoryRoot, "config", "user.email", "snapshot@example.invalid");
            await RunGitAsync(repositoryRoot, "config", "user.name", "Snapshot Test");
            await File.WriteAllTextAsync(Path.Combine(repositoryRoot, "Scoped", "source.cs"), "tracked source");
            await RunGitAsync(repositoryRoot, "add", ".");
            await RunGitAsync(repositoryRoot, "commit", "--quiet", "-m", "baseline");
            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);
            ChangeSetSnapshot initial = await service.GetAsync(["Scoped"], CancellationToken.None);

            await RunGitAsync(repositoryRoot, "mv", "Scoped/source.cs", "Unrelated/source.cs");
            await service.RefreshAsync(CancellationToken.None);
            ChangeSetSnapshot moved = await service.GetAsync(["Scoped"], CancellationToken.None);

            Assert.Equal(["Scoped/source.cs"], moved.ChangedPaths);
            Assert.False(string.Equals(initial.Fingerprint, moved.Fingerprint, StringComparison.Ordinal));
        } finally {
            foreach (string path in Directory.EnumerateFiles(resolvedRoot, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(resolvedRoot, recursive: true);
        }
    }

    [Theory]
    [InlineData("Unrelated/source.cs")]
    [InlineData(".artifacts/source.cs")]
    public void WatcherRename_InvalidatesOldScopeEvenWhenDestinationIsIgnored(string destination) {
        string repositoryRoot = Path.GetFullPath(Path.Combine(Path.GetTempPath(), $"fooddiary-snapshot-rename-{Guid.NewGuid():N}"));
        if (!string.Equals(Path.GetDirectoryName(repositoryRoot), Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.Ordinal)) {
            throw new InvalidOperationException("Unsafe snapshot fixture path.");
        }
        Directory.CreateDirectory(repositoryRoot);
        try {
            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);
            MethodInfo handler = typeof(ChangeSetSnapshotService).GetMethod(
                "OnChanged", BindingFlags.Instance | BindingFlags.NonPublic)!;
            MethodInfo pending = typeof(ChangeSetSnapshotService).GetMethod(
                "HasRelevantPendingChange", BindingFlags.Instance | BindingFlags.NonPublic)!;

            handler.Invoke(service, [service, new RenamedEventArgs(WatcherChangeTypes.Renamed, repositoryRoot, destination, "Scoped/source.cs")]);

            Assert.Equal(true, pending.Invoke(service, [new[] { "Scoped" }]));
        } finally {
            Directory.Delete(repositoryRoot);
        }
    }

    [Fact]
    public async Task RepositorySourceFingerprint_MatchesOrderedGitHashesAcrossBatchesAndWorktreeChanges() {
        string root = Directory.CreateTempSubdirectory("wiki-receipt-").FullName;
        try {
            await RunGitAsync(root, "init", "--quiet");
            await RunGitAsync(root, "config", "core.autocrlf", "false");
            // More than one batch, with different contents at each position.
            string[] files = [.. Enumerable.Range(0, 515).Select(i => FormattableString.Invariant($"row{i}.txt"))];
            foreach (string path in files) {
                await File.WriteAllTextAsync(Path.Combine(root, path), path + "\r\n");
            }
            await File.WriteAllTextAsync(Path.Combine(root, ".gitattributes"), "*.txt -text\n");
            await File.WriteAllTextAsync(Path.Combine(root, ".gitignore"), "ignored.txt\n");
            await File.WriteAllTextAsync(Path.Combine(root, "ignored.txt"), "ignored");
            await RunGitAsync(root, "add", ".");
            File.Delete(Path.Combine(root, files[0]));
            await File.WriteAllTextAsync(Path.Combine(root, files[1]), "staged\r\n");
            await RunGitAsync(root, "add", files[1]);
            await File.WriteAllTextAsync(Path.Combine(root, ".gitattributes"), "*.txt text eol=lf\n");
            await File.WriteAllTextAsync(Path.Combine(root, "новая запись.txt"), "untracked\r\n");
            Directory.CreateDirectory(Path.Combine(root, ".llm-wiki", "generated"));
            await File.WriteAllTextAsync(Path.Combine(root, ".llm-wiki", "generated", "index.json"), "{}");
            string[] paths = [.. files.Skip(1).Append(".gitattributes").Append(".gitignore")
                .Append("новая запись.txt").Order(StringComparer.OrdinalIgnoreCase)];
            string original = await RepositorySourceFingerprint.ComputeAsync(root, CancellationToken.None);
            Assert.Equal(await HashInReceiptOrderAsync(), original);

            string edited = Path.Combine(root, files[1]);
            DateTime time = File.GetLastWriteTimeUtc(edited);
            await File.WriteAllTextAsync(edited, "edited\r\n");
            File.SetLastWriteTimeUtc(edited, time);
            string current = await RepositorySourceFingerprint.ComputeAsync(root, CancellationToken.None);
            Assert.NotEqual(original, current, StringComparer.Ordinal);
            Assert.Equal(await HashInReceiptOrderAsync(), current);

            async Task<string> HashInReceiptOrderAsync() {
                string output = await RunGitAsync(root, ["hash-object", "--", .. paths]);
                string[] hashes = output.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                Assert.Equal(paths.Length, hashes.Length);
                string receipt = string.Concat(paths.Select((path, i) => $"{path}:{hashes[i]}\n"));
                return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(receipt)));
            }
        } finally {
            foreach (string path in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public async Task RepositorySourceFingerprint_EmptyInventoryHashesEmptyBytes() {
        string root = Directory.CreateTempSubdirectory("wiki-empty-receipt-").FullName;
        try {
            await RunGitAsync(root, "init", "--quiet");
            string actual = await RepositorySourceFingerprint.ComputeAsync(root, CancellationToken.None);
            Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(""u8)), actual);
        } finally {
            Directory.Delete(root, recursive: true);
        }
    }

    private static async Task<string> RunGitAsync(string repositoryRoot, params string[] arguments) {
        using Process process = new() {
            StartInfo = new ProcessStartInfo {
                FileName = "git",
                WorkingDirectory = repositoryRoot,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            },
        };
        foreach (string argument in arguments) {
            process.StartInfo.ArgumentList.Add(argument);
        }
        GitProcessEnvironment
            .ClearLocalRepositoryVariables(process.StartInfo);
        process.Start();
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(30));
        Task<string> output = process.StandardOutput.ReadToEndAsync(timeout.Token);
        Task<string> error = process.StandardError.ReadToEndAsync(timeout.Token);
        try {
            await process.WaitForExitAsync(timeout.Token);
        } catch (OperationCanceledException exception) {
            if (!process.HasExited) { process.Kill(entireProcessTree: true); }
            throw new TimeoutException("Git fixture command exceeded its 30-second timeout.", exception);
        }
        Assert.True(process.ExitCode == 0, await error);
        return await output;
    }

    [Theory]
    [InlineData("Scoped/source.cs", "Unrelated/source.cs")]
    [InlineData("Область/файл.cs", "Другая/файл.cs")]
    [InlineData("Scoped/source.cs", "Scoped/Source.cs")]
    [InlineData("Scoped/İ.cs", "Scoped/j.cs")]
    [InlineData("Scoped/source.cs", "Unrelated/source.cs", 24)]
    public async Task GetAsync_WithTrackedRename_MatchesRealNodeGraphFingerprint(
        string sourcePath,
        string destinationPath,
        int additionalFileCount = 0) {
        string repositoryRoot = Path.GetFullPath(Path.Combine(Path.GetTempPath(), $"fooddiary-snapshot-parity-{Guid.NewGuid():N}"));
        if (!string.Equals(Path.GetDirectoryName(repositoryRoot), Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar), StringComparison.Ordinal)) {
            throw new InvalidOperationException("Unsafe snapshot fixture path.");
        }
        string sourceRoot = RepositoryRootResolver.Resolve();
        Directory.CreateDirectory(Path.Combine(repositoryRoot, ".llm-wiki", "tools"));
        Directory.CreateDirectory(Path.Combine(repositoryRoot, ".llm-wiki", "policies"));
        Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(repositoryRoot, sourcePath))!);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(repositoryRoot, destinationPath))!);
        try {
            foreach (string file in Directory.EnumerateFiles(Path.Combine(sourceRoot, ".llm-wiki", "tools"), "*.mjs")) {
                File.Copy(file, Path.Combine(repositoryRoot, ".llm-wiki", "tools", Path.GetFileName(file)));
            }
            File.Copy(Path.Combine(sourceRoot, ".llm-wiki", "policies", "context-search-ranking.json"),
                Path.Combine(repositoryRoot, ".llm-wiki", "policies", "context-search-ranking.json"));
            await File.WriteAllTextAsync(Path.Combine(repositoryRoot, ".gitignore"), ".artifacts/\n");
            await File.WriteAllTextAsync(Path.Combine(repositoryRoot, sourcePath), "tracked source");
            await RunGitAsync(repositoryRoot, "init", "--quiet");
            await RunGitAsync(repositoryRoot, "config", "user.email", "snapshot@example.invalid");
            await RunGitAsync(repositoryRoot, "config", "user.name", "Snapshot Test");
            await RunGitAsync(repositoryRoot, "add", ".");
            await RunGitAsync(repositoryRoot, "commit", "--quiet", "-m", "baseline");
            await RunGitAsync(repositoryRoot, "mv", "-f", sourcePath, destinationPath);
            // Mixed sizes exercise concurrent reads alongside a now-missing rename source.
            List<string> expectedPaths = [sourcePath, destinationPath];
            for (int index = 0; index < additionalFileCount; index++) {
                string path = FormattableString.Invariant($"extra-{index}.cs");
                expectedPaths.Add(path);
                await File.WriteAllTextAsync(Path.Combine(repositoryRoot, path), new string('x', index * 1024));
            }
            // A clean file with stale stat data normally prompts Git to rewrite the index.
            File.SetLastWriteTimeUtc(Path.Combine(repositoryRoot, ".gitignore"), DateTime.UtcNow.AddHours(-1));
            string indexPath = Path.Combine(repositoryRoot, ".git", "index");
            byte[] originalIndex = await File.ReadAllBytesAsync(indexPath);
            using var service = new ChangeSetSnapshotService(TimeProvider.System, repositoryRoot);
            ChangeSetSnapshot snapshot = await service.GetAsync(CancellationToken.None);
            Assert.Equal(expectedPaths.Order(StringComparer.Ordinal), snapshot.ChangedPaths, StringComparer.Ordinal);
            using Process process = new() {
                StartInfo = new ProcessStartInfo {
                    FileName = "node",
                    WorkingDirectory = repositoryRoot,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                },
            };
            process.StartInfo.ArgumentList.Add(Path.Combine(repositoryRoot, ".llm-wiki", "tools", "code-graph.mjs"));
            process.StartInfo.ArgumentList.Add("status");
            GitProcessEnvironment.ClearLocalRepositoryVariables(process.StartInfo);
            using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(30));
            process.Start();
            Task<string> output = process.StandardOutput.ReadToEndAsync(timeout.Token);
            Task<string> error = process.StandardError.ReadToEndAsync(timeout.Token);
            try {
                await process.WaitForExitAsync(timeout.Token);
            } catch (OperationCanceledException) {
                if (!process.HasExited) { process.Kill(entireProcessTree: true); }
                throw;
            }
            Assert.True(process.ExitCode == 0, await error);
            using var status = JsonDocument.Parse(await output);
            Assert.Equal(snapshot.Fingerprint, status.RootElement.GetProperty("currentChangeSetFingerprint").GetString());
            Assert.Equal(snapshot.ChangedPaths.Count, status.RootElement["currentWorkspace"]["changedPathCount"].GetInt32());
            Assert.Equal(originalIndex, await File.ReadAllBytesAsync(indexPath, timeout.Token));
        } finally {
            foreach (string path in Directory.EnumerateFiles(repositoryRoot, "*", SearchOption.AllDirectories)) {
                File.SetAttributes(path, FileAttributes.Normal);
            }
            Directory.Delete(repositoryRoot, recursive: true);
        }
    }
}
