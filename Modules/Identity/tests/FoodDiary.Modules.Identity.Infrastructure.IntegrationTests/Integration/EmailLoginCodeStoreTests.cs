using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using FoodDiary.Modules.Users.Contracts.Models;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FoodDiary.Modules.Identity.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class EmailLoginCodeStoreTests(PostgresDatabaseFixture databaseFixture) {
    private readonly EphemeralDataProtectionProvider _protection = new();
    private readonly TestClock _clock = new();

    [RequiresDockerFact]
    public async Task Resend_FencesPreviousProofAndPreservesBudgetUntilWindowResets() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        await using IdentityDbContext context = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        EmailLoginCodeStore store = Store(context);
        var target = new UserEmailLoginTargetModel("otp@example.com", "en", UserId: null, SecurityVersion: 0);
        var first = EmailLoginProof.Create(target, "000001");
        var next = EmailLoginProof.Create(target, "001002");
        Assert.True(await IssueAsync(context, first));
        Assert.False(await IssueAsync(context, next));
        Assert.Equal(first, await store.FindActiveAsync(" OTP@EXAMPLE.COM ", CancellationToken.None));
        EmailLoginChallenge stored = await context.EmailLoginChallenges.AsNoTracking().SingleAsync(row => row.ChallengeId == first.ChallengeId);
        Assert.DoesNotContain(first.CodeHash, stored.ProtectedProof, StringComparison.Ordinal);
        Assert.DoesNotContain(target.Email, stored.ProtectedProof, StringComparison.Ordinal);
        _clock.Advance(1);
        Assert.True(await IssueAsync(context, next));
        await store.RecordFailureAsync(first, CancellationToken.None);
        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            Assert.False(await store.TryConsumeAsync(first, CancellationToken.None));
            await transaction.CommitAsync();
        }
        Assert.Equal(next, await store.FindActiveAsync(target.Email, CancellationToken.None));
        Assert.Equal(5, await context.EmailLoginChallenges.AsNoTracking()
            .Where(row => row.ChallengeId == next.ChallengeId).Select(row => row.AttemptsLeft).SingleAsync());

        for (int index = 0; index < 3; index++) {
            _clock.Advance(1);
            Assert.True(await IssueAsync(context, EmailLoginProof.Create(target, "007777")));
        }
        _clock.Advance(1);
        Assert.False(await IssueAsync(context, EmailLoginProof.Create(target, "000000")));
        _clock.Advance(55);
        Assert.True(await IssueAsync(context, EmailLoginProof.Create(target, "000000")));
    }

    [RequiresDockerFact]
    public async Task Consumption_TestsExpiryAtWriteAndRollsBackWithSession() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        await using IdentityDbContext context = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        EmailLoginCodeStore store = Store(context);
        var target = new UserEmailLoginTargetModel("expire@example.com", "ru", UserId: null, SecurityVersion: 0);
        var proof = EmailLoginProof.Create(target, "000009");
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.TryIssueAsync(proof, CancellationToken.None));
        Assert.True(await IssueAsync(context, proof));
        await using (IDbContextTransaction rollback = await context.Database.BeginTransactionAsync()) {
            Assert.True(await store.TryConsumeAsync(proof, CancellationToken.None));
            await rollback.RollbackAsync();
        }
        Assert.Equal(proof, await store.FindActiveAsync(target.Email, CancellationToken.None));
        _clock.Advance(10);
        Assert.Null(await store.FindActiveAsync(target.Email, CancellationToken.None));
        await using IDbContextTransaction expired = await context.Database.BeginTransactionAsync();
        Assert.False(await store.TryConsumeAsync(proof, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task ConcurrentIssuance_ReservesOneSendAndNeverUnderflowsAttempts() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        string connection = database.Database.GetConnectionString()!;
        var target = new UserEmailLoginTargetModel("race@example.com", "en", UserId: null, SecurityVersion: 0);
        await using IdentityDbContext first = IdentityContextTestFactory.Create(connection);
        await using IdentityDbContext second = IdentityContextTestFactory.Create(connection);
        bool[] results = await Task.WhenAll(IssueAsync(first, EmailLoginProof.Create(target, "222222")),
            IssueAsync(second, EmailLoginProof.Create(target, "111111")));
        Assert.Single(results, value => value);
        EmailLoginProof? active = await Store(first).FindActiveAsync(target.Email, CancellationToken.None);
        Assert.NotNull(active);
        for (int i = 0; i < 3; i++) {
            await Task.WhenAll(Store(first).RecordFailureAsync(active, CancellationToken.None),
                Store(second).RecordFailureAsync(active, CancellationToken.None));
        }
        Assert.Null(await Store(first).FindActiveAsync(target.Email, CancellationToken.None));
        EmailLoginChallenge row = await first.EmailLoginChallenges.AsNoTracking().SingleAsync(item => item.ChallengeId == active.ChallengeId);
        Assert.Equal(0, row.AttemptsLeft);
        Assert.Empty(row.ProtectedProof);
    }

    private async Task<bool> IssueAsync(IdentityDbContext context, EmailLoginProof proof) {
        await using IDbContextTransaction transaction = await context.Database.BeginTransactionAsync();
        bool issued = await Store(context).TryIssueAsync(proof, CancellationToken.None);
        await transaction.CommitAsync();
        return issued;
    }

    private EmailLoginCodeStore Store(IdentityDbContext context) => new(context, _protection, _clock, static _ => Task.CompletedTask);

    private sealed class TestClock : TimeProvider {
        private DateTimeOffset _now = new(2026, 12, 20, 12, 0, 0, TimeSpan.Zero);
        public void Advance(int minutes) => _now = _now.AddMinutes(minutes);
        public override DateTimeOffset GetUtcNow() => _now;
    }
}
