using System.Diagnostics.Metrics;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Email.PersistenceModel;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Outbox.Abstractions;
using FoodDiary.Outbox.Infrastructure.Diagnostics;
using FoodDiary.Outbox.Infrastructure.Options;
using FoodDiary.Outbox.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class QueueQueryBudgetIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime Now = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    public async Task Recognition_EmptyClaimOnlySelectsAndWritingClaimsStillVerifyCommitAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("claim-budget@example.test", "hash");
        var image = ImageAsset.Create(user.Id, "recognition/budget.jpg", "https://example.test/budget.jpg");
        image.Confirm();
        seed.Users.Add(user);
        seed.ImageAssets.Add(image);
        await seed.SaveChangesAsync();
        await using var capture = new NpgsqlCommandCapture(seed.Database.GetConnectionString()!);
        DbContextOptions<AiDbContext> options = new DbContextOptionsBuilder<AiDbContext>().UseNpgsql(capture.DataSource).Options;
        var store = new FoodRecognitionJobStore(options, new TestClock(), Substitute.For<ISender>());

        Assert.Null(await store.ClaimAsync(CancellationToken.None));
        Assert.Contains("FOR UPDATE SKIP LOCKED", Assert.Single(capture.Commands), StringComparison.Ordinal);

        capture.Commands.Clear();
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), user.Id.Value, image.Id.Value, image.Url,
            Description: null, "Queued", Now.AddMinutes(-1), Now);
        Assert.True((await store.CreateAsync(job, CancellationToken.None)).IsSuccess);
        Assert.Single(capture.Commands, IsCommitVerification);
        capture.Commands.Clear();
        FoodRecognitionClaim taken = Assert.IsType<FoodRecognitionClaim>(await store.ClaimAsync(CancellationToken.None));
        Assert.Equal(job.Id, taken.Job.Id);
        Assert.Single(capture.Commands, IsCommitVerification);

        capture.Commands.Clear();
        Assert.Null(await store.ClaimAsync(CancellationToken.None));
        Assert.Contains("FOR UPDATE SKIP LOCKED", Assert.Single(capture.Commands), StringComparison.Ordinal);
    }

    [RequiresDockerFact]
    public async Task EmptyOutboxes_ObserveZeroAgeWithOneCommandPerPollAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        await using var capture = new NpgsqlCommandCapture(seed.Database.GetConnectionString()!);
        await using var worker = new FoodDiaryDbContext(
            new DbContextOptionsBuilder<FoodDiaryDbContext>().UseNpgsql(capture.DataSource).Options);

        await AssertIdlePollAsync(worker, worker.EmailOutbox, "\"EmailOutbox\"", capture, expectedAgeSeconds: 0);
        await AssertIdlePollAsync(worker, worker.AchievementEvaluationOutbox, "\"AchievementEvaluationOutbox\"", capture, expectedAgeSeconds: 0);
        await AssertIdlePollAsync(worker, worker.ImageObjectDeletionOutbox, "\"ImageObjectDeletionOutbox\"", capture, expectedAgeSeconds: 0);
    }

    [RequiresDockerFact]
    public async Task Outbox_IdlePollIncludesDelayedAndLeasedRowsAndWritingClaimCountsExpiredLeasesAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        EmailOutboxMessage processed = CreateEmail(Now.AddHours(-4));
        processed.MarkProcessed(Now);
        EmailOutboxMessage dead = CreateEmail(Now.AddHours(-3));
        dead.MarkDeadLettered("permanent", Now);
        EmailOutboxMessage delayed = CreateEmail(Now.AddMinutes(-7));
        delayed.MarkFailed("retry", Now.AddMinutes(10));
        EmailOutboxMessage leased = CreateEmail(Now.AddMinutes(-5));
        leased.MarkClaimed(Now.AddMinutes(1), "other");
        seed.EmailOutbox.AddRange(processed, dead, delayed, leased);
        await seed.SaveChangesAsync();
        await using var capture = new NpgsqlCommandCapture(seed.Database.GetConnectionString()!);
        await using var worker = new FoodDiaryDbContext(
            new DbContextOptionsBuilder<FoodDiaryDbContext>().UseNpgsql(capture.DataSource).Options);

        await AssertIdlePollAsync(worker, worker.EmailOutbox, "\"EmailOutbox\"", capture, expectedAgeSeconds: 420);
        delayed.MarkProcessed(Now);
        await seed.SaveChangesAsync();
        await AssertIdlePollAsync(worker, worker.EmailOutbox, "\"EmailOutbox\"", capture, expectedAgeSeconds: 300);

        capture.Commands.Clear();
        OutboxClaimBatch<EmailOutboxMessage> excluded = await OutboxMessageClaimer.ClaimDueAsync(
            worker, worker.EmailOutbox, "\"EmailOutbox\"", 1, Now.AddMinutes(2), TimeSpan.FromMinutes(5),
            cancellationToken: CancellationToken.None, allowedMessageIds: [dead.Id]);
        Assert.Empty(excluded.Messages);
        Assert.Null(excluded.PendingSnapshot);
        Assert.Single(capture.Commands);

        capture.Commands.Clear();
        OutboxClaimBatch<EmailOutboxMessage> claim = await OutboxMessageClaimer.ClaimDueAsync(
            worker, worker.EmailOutbox, "\"EmailOutbox\"", 1, Now.AddMinutes(2), TimeSpan.FromMinutes(5),
            cancellationToken: CancellationToken.None);
        EmailOutboxMessage claimed = Assert.Single(claim.Messages);
        Assert.Multiple(
            () => Assert.Equal(leased.Id, claimed.Id),
            () => Assert.Equal(1, claim.ReclaimedCount),
            () => Assert.Null(claim.PendingSnapshot),
            () => Assert.NotEqual("other", claimed.LockedBy, StringComparer.Ordinal),
            () => Assert.Equal(4, capture.Commands.Count));
        Assert.Single(capture.Commands, IsCommitVerification);
    }

    private static async Task AssertIdlePollAsync<TMessage>(FoodDiaryDbContext context, DbSet<TMessage> messages,
        string table, NpgsqlCommandCapture capture, int expectedAgeSeconds) where TMessage : class, IOutboxMessage {
        capture.Commands.Clear();
        string outbox = $"budget-{table}";
        double? ageSeconds = null;
        using var listener = new MeterListener();
        listener.InstrumentPublished = static (instrument, observer) => {
            if (instrument == OutboxTelemetry.OutboxOldestPendingAge) {
                observer.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<double>((_, value, tags, _) => {
            foreach (KeyValuePair<string, object?> tag in tags) {
                if (string.Equals(tag.Key, "fooddiary.outbox.name", StringComparison.Ordinal) && outbox.Equals(tag.Value)) {
                    ageSeconds = value;
                }
            }
        });
        listener.Start();

        int processed = await OutboxProcessingEngine.ProcessDueAsync(context, messages, table, outbox, 2,
            new OutboxProcessingOptions(), new TestClock(), static (_, _) => throw new InvalidOperationException("Unexpected delivery."),
            static message => message.Id, NullLogger.Instance, cancellationToken: CancellationToken.None);
        listener.RecordObservableInstruments();
        string sql = Assert.Single(capture.Commands);
        Assert.Multiple(
            () => Assert.Contains("FOR UPDATE SKIP LOCKED", sql, StringComparison.Ordinal),
            () => Assert.Equal(0, processed),
            () => Assert.Equal(expectedAgeSeconds, ageSeconds));
    }

    private static bool IsCommitVerification(string sql) => sql.Contains("pg_current_xact_id()", StringComparison.Ordinal);

    private static EmailOutboxMessage CreateEmail(DateTime created) => EmailOutboxMessage.Create(
        new EmailMessage("sender@example.test", "Fixture", ["recipient@example.test"], "Budget", "<p>Test</p>", TextBody: null), created);

    [ExcludeFromCodeCoverage]
    private sealed class TestClock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(Now);
    }
}
