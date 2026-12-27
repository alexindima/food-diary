using FoodDiary.Modules.Export.Infrastructure.Services;
using Microsoft.AspNetCore.DataProtection;

namespace FoodDiary.Modules.Export.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class CycleExportCodeStoreTests {
    private const string Binding = "session|2026-01-01|2026-01-31|email";
    private const string Code = "012345";
    private readonly Guid _user = Guid.NewGuid();
    private readonly Guid _challenge = Guid.NewGuid();
    private readonly TestClock _clock = new();
    private readonly InMemoryCycleExportCodeStore _store;

    public CycleExportCodeStoreTests() {
        _store = new InMemoryCycleExportCodeStore(new EphemeralDataProtectionProvider(), _clock);
    }

    [Fact]
    public async Task Redeem_BindsUserChallengeAndScope_AndCannotBeReplayedAsync() {
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(Guid.NewGuid(), _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(_user, Guid.NewGuid(), Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(_user, _challenge, "another export", Code, CancellationToken.None));
        Assert.True(await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryIssueAsync(_user, Guid.NewGuid(), Binding, Code, CancellationToken.None));
    }

    [Theory]
    [InlineData(299, true)]
    [InlineData(300, false)]
    public async Task Redeem_ExpiresExactlyFiveMinutesAfterIssueAsync(int seconds, bool accepted) {
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        _clock.Advance(seconds);
        Assert.Equal(accepted, await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
    }

    [Theory]
    [InlineData(4, true)]
    [InlineData(5, false)]
    public async Task Redeem_AllowsFiveAttemptsIncludingMismatchedScopeAsync(int failures, bool accepted) {
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(_user, _challenge, "different scope", Code, CancellationToken.None));
        for (int i = 1; i < failures; i++) {
            Assert.False(await _store.TryConsumeAsync(_user, _challenge, Binding, "543210", CancellationToken.None));
        }

        Assert.Equal(accepted, await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
    }

    [Fact]
    public async Task Resend_ReplacesThePreviousChallenge_AndIgnoresStaleRevocationAsync() {
        var replacement = Guid.NewGuid();
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        _clock.Advance(59);
        Assert.False(await _store.TryIssueAsync(_user, replacement, "new scope", "654321", CancellationToken.None));
        _clock.Advance(1);
        Assert.True(await _store.TryIssueAsync(_user, replacement, "new scope", "654321", CancellationToken.None));
        await _store.RevokeAsync(_user, _challenge, CancellationToken.None);
        Assert.False(await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryConsumeAsync(_user, replacement, "new scope", Code, CancellationToken.None));
        Assert.True(await _store.TryConsumeAsync(_user, replacement, "new scope", "654321", CancellationToken.None));
    }

    [Fact]
    public async Task Revoke_InvalidatesOnlyTheMatchingCode_AndRetainsCooldownAsync() {
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        await _store.RevokeAsync(_user, _challenge, CancellationToken.None);
        Assert.False(await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        Assert.False(await _store.TryIssueAsync(_user, Guid.NewGuid(), Binding, Code, CancellationToken.None));
        Assert.True(await _store.TryIssueAsync(Guid.NewGuid(), Guid.NewGuid(), Binding, Code, CancellationToken.None));
    }

    [Fact]
    public async Task Issue_EnforcesARollingHourEvenAfterRedemptionAsync() {
        for (int i = 0; i < 5; i++) {
            var challenge = Guid.NewGuid();
            Assert.True(await _store.TryIssueAsync(_user, challenge, Binding, Code, CancellationToken.None));
            Assert.True(await _store.TryConsumeAsync(_user, challenge, Binding, Code, CancellationToken.None));
            _clock.Advance(120);
        }

        _clock.Advance(2999);
        Assert.False(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        _clock.Advance(1);
        Assert.True(await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None));
        _clock.Advance(60);
        Assert.False(await _store.TryIssueAsync(_user, Guid.NewGuid(), Binding, Code, CancellationToken.None));
    }

    [Fact]
    public async Task ConcurrentRequests_CanIssueAndRedeemOnlyOnceAsync() {
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool>[] issues = [.. Enumerable.Range(0, 16).Select(async _ => {
            await start.Task;
            return await _store.TryIssueAsync(_user, _challenge, Binding, Code, CancellationToken.None);
        })];
        start.SetResult();
        Assert.Single(await Task.WhenAll(issues), success => success);

        var redeem = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool>[] redemptions = [.. Enumerable.Range(0, 16).Select(async _ => {
            await redeem.Task;
            return await _store.TryConsumeAsync(_user, _challenge, Binding, Code, CancellationToken.None);
        })];
        redeem.SetResult();
        Assert.Single(await Task.WhenAll(redemptions), success => success);
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestClock : TimeProvider {
        private DateTimeOffset _now = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(int seconds) => _now = _now.AddSeconds(seconds);
    }
}
