using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class WikiQueryServiceTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetTestPlanAsync_DiscardsChangedSnapshotBeforeCachePublication(bool explicitPath) {
        const string source = "Modules/Meals/Application/Handler.cs";
        ChangeSetSnapshot initial = new("abc123", "before", [source], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(initial);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>())
            .Returns(initial with { Fingerprint = "edited" }, initial);
        WikiCommandResult invalid = CreateResult("test-plan", []);
        WikiCommandResult valid = CreateResult("test-plan", []);
        _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(invalid, valid);
        WikiQueryService service = new(_executor, _snapshots);

        Task<WikiCommandResult> PlanAsync() =>
            service.GetTestPlanAsync("Check meal", explicitPath ? [source] : null, changedPaths: null, executedChecks: null, CancellationToken.None);
        DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(PlanAsync);
        Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, error.ErrorCode);
        Assert.Same(valid, await PlanAsync());
        Assert.Same(valid, await PlanAsync());
        await _executor.Received(2).ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetTestPlanAsync_InvalidatesPrivateProjectionWithoutExpandingPlannedChanges() {
        const string source = "Modules/Meals/Application/Handler.cs";
        const string index = ".llm-wiki/generated/repository-catalog.json";
        ChangeSetSnapshot snapshot = new("abc123", "original", [], DateTimeOffset.UtcNow);
        ChangeSetSnapshot changed = snapshot with { Fingerprint = "updated", ChangedPaths = [index] };
        _snapshots.GetAsync(Arg.Is<IReadOnlyList<string>?>(paths => paths != null && paths.Contains(index)), Arg.Any<CancellationToken>())
            .Returns(snapshot, changed);
        _snapshots.RefreshAsync(Arg.Is<IReadOnlyList<string>?>(paths => paths != null && paths.Contains(index)), Arg.Any<CancellationToken>())
            .Returns(snapshot, changed);
        _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(_ => CreateResult("test-plan", []));
        WikiQueryService service = new(_executor, _snapshots);
        Task<WikiCommandResult> PlanAsync() =>
            service.GetTestPlanAsync("Check meal", [source], changedPaths: null, executedChecks: null, CancellationToken.None);

        Assert.NotSame(await PlanAsync(), await PlanAsync());
        await _executor.Received(2).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source) && args.Contains("-NoBaseline") && !args.Contains("-ChangedPath") && !args.Contains(index)),
            Arg.Any<CancellationToken>());
    }
}
