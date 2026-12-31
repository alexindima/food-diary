using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Infrastructure.Authentication;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class AuthEmailSendLimiterTests {
    private const string Email = "user@example.com";
    private const AuthEmailPurpose Purpose = AuthEmailPurpose.PasswordReset;

    [Fact]
    public async Task RejectedRequests_DoNotExtendTheMinute_AndEquivalentAddressesShareTheLimitAsync() {
        var clock = new TestClock();
        var limiter = new InMemoryAuthEmailSendLimiter(clock);
        Assert.True(await limiter.TryAcquireAsync(" USER@example.COM ", Purpose, CancellationToken.None));
        clock.Advance(TimeSpan.FromMilliseconds(59_999));
        Assert.False(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
        clock.Advance(TimeSpan.FromMilliseconds(1));
        Assert.True(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
    }

    [Fact]
    public async Task RollingHour_ReleasesOnlyTheExpiredSends_IndependentlyForEachPurposeAndAddressAsync() {
        var clock = new TestClock();
        var limiter = new InMemoryAuthEmailSendLimiter(clock);
        for (int i = 0; i < 5; i++) {
            foreach (AuthEmailPurpose purpose in Enum.GetValues<AuthEmailPurpose>()) {
                Assert.True(await limiter.TryAcquireAsync(Email, purpose, CancellationToken.None));
            }
            clock.Advance(TimeSpan.FromMinutes(2));
        }
        clock.Advance(TimeSpan.FromMinutes(50) - TimeSpan.FromMilliseconds(1));
        foreach (AuthEmailPurpose purpose in Enum.GetValues<AuthEmailPurpose>()) {
            Assert.False(await limiter.TryAcquireAsync(Email, purpose, CancellationToken.None));
            Assert.True(await limiter.TryAcquireAsync("other@example.com", purpose, CancellationToken.None));
        }
        clock.Advance(TimeSpan.FromMilliseconds(1));
        Assert.True(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
        clock.Advance(TimeSpan.FromMinutes(1));
        Assert.False(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
        clock.Advance(TimeSpan.FromMinutes(1));
        Assert.True(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
    }

    [Fact]
    public async Task ConcurrentRequests_ReceiveOneReservationAsync() {
        var limiter = new InMemoryAuthEmailSendLimiter(new TestClock());
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool>[] attempts = [.. Enumerable.Range(0, 32).Select(async i => {
            await start.Task;
            return await limiter.TryAcquireAsync(i % 2 == 0 ? Email : "  USER@example.COM", Purpose, CancellationToken.None);
        })];
        start.SetResult();
        bool[] results = await Task.WhenAll(attempts);
        Assert.Single(results, acquired => acquired);
    }

    [Fact]
    public async Task Capacity_DoesNotEvictLiveReservationsOrBlockOtherPurposes_AndExpiredEntriesAreReclaimedAsync() {
        var clock = new TestClock();
        var limiter = new InMemoryAuthEmailSendLimiter(clock);
        for (int i = 0; i < 10_000; i++) {
            string address = FormattableString.Invariant($"user{i}@example.com");
            Assert.True(await limiter.TryAcquireAsync(address, Purpose, CancellationToken.None));
        }
        Assert.False(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
        Assert.False(await limiter.TryAcquireAsync("user0@example.com", Purpose, CancellationToken.None));
        Assert.True(await limiter.TryAcquireAsync(Email, AuthEmailPurpose.EmailLoginCode, CancellationToken.None));
        clock.Advance(TimeSpan.FromHours(1));
        Assert.True(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
    }

    [Fact]
    public async Task CancelledRequest_DoesNotConsumeTheReservationAsync() {
        var limiter = new InMemoryAuthEmailSendLimiter(new TestClock());
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => limiter.TryAcquireAsync(Email, Purpose, cancellation.Token));
        Assert.True(await limiter.TryAcquireAsync(Email, Purpose, CancellationToken.None));
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestClock : TimeProvider {
        private DateTimeOffset _now = new(2026, 10, 26, 12, 55, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan duration) => _now += duration;
    }
}
