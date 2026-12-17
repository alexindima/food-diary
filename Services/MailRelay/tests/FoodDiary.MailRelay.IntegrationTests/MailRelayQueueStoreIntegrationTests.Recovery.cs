using FoodDiary.MailRelay.Application.DeliveryEvents.Services;
using FoodDiary.MailRelay.Application.Emails.Services;
using FoodDiary.MailRelay.Application.Queue.Models;
using FoodDiary.MailRelay.Domain.DeliveryEvents;
using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Options;
using FoodDiary.MailRelay.Infrastructure.Services;
using FoodDiary.MailRelay.Presentation.Features.Email.Mappings;
using FoodDiary.MailRelay.Presentation.Features.Email.Requests;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.Extensions.Options;
using Npgsql;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.MailRelay.IntegrationTests;

public sealed partial class MailRelayQueueStoreIntegrationTests {
    [RequiresDockerFact]
    public async Task ConcurrentProviderReplay_AppliesSuppressionOnceAndRespectsManualRemovalAfterRestart() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        var service = new MailRelayDeliveryEventIngestionService(store);
        IngestMailEventRequest request = MapHardBounce();

        Result<MailRelayDeliveryEventEntry>[] ingested = await Task.WhenAll(
            service.IngestAsync(request, CancellationToken.None),
            service.IngestAsync(request, CancellationToken.None));
        MailRelayDeliveryEventEntry first = ResultAssert.Success(ingested[0]);
        Assert.Equal(first, ResultAssert.Success(ingested[1]));
        Assert.Single(await store.GetSuppressedRecipientsAsync([request.Email], CancellationToken.None));
        Assert.True(await store.RemoveSuppressionAsync(request.Email, CancellationToken.None));

        var restarted = new MailRelayDeliveryEventIngestionService(CreateStore(dataSource));
        MailRelayDeliveryEventEntry replay = ResultAssert.Success(await restarted.IngestAsync(request, CancellationToken.None));
        Assert.Equal(first, replay);
        Assert.Equal(1, await CountRowsAsync(dataSource, "mailrelay_delivery_events"));
        Assert.Empty(await store.GetSuppressedRecipientsAsync([request.Email], CancellationToken.None));

        MailRelayDeliveryEventEntry later = ResultAssert.Success(await restarted.IngestAsync(
            request with { ProviderEventId = "new-bounce" }, CancellationToken.None));
        Assert.NotEqual(first.Id, later.Id);
        Assert.Single(await store.GetSuppressedRecipientsAsync([request.Email], CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task SuppressionWriteFailure_RollsBackEventAndAllowsRetry() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        var service = new MailRelayDeliveryEventIngestionService(store);
        IngestMailEventRequest request = MapHardBounce();
        await using NpgsqlCommand reject = dataSource.CreateCommand(
            "alter table mailrelay_suppressions add constraint reject_write check (false)");
        await reject.ExecuteNonQueryAsync();

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() =>
            service.IngestAsync(request, CancellationToken.None));
        Assert.Equal(PostgresErrorCodes.CheckViolation, failure.SqlState);
        Assert.Equal(0, await CountRowsAsync(dataSource, "mailrelay_delivery_events"));
        Assert.Empty(await store.GetSuppressedRecipientsAsync([request.Email], CancellationToken.None));

        await using NpgsqlCommand allow = dataSource.CreateCommand("alter table mailrelay_suppressions drop constraint reject_write");
        await allow.ExecuteNonQueryAsync();
        ResultAssert.Success(await service.IngestAsync(request, CancellationToken.None));
        Assert.Equal(1, await CountRowsAsync(dataSource, "mailrelay_delivery_events"));
        Assert.Single(await store.GetSuppressedRecipientsAsync([request.Email], CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task ExpiredOutboxClaim_CanBeReclaimedOnceAndRejectsOldAcknowledgements() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        IOptions<MailRelayQueueOptions> options = MsOptions.Create(new MailRelayQueueOptions());
        var owner = new MailRelayQueueStore(dataSource, options, FixedTime);
        var peer = new MailRelayQueueStore(dataSource, options, FixedTime);
        QueuedEmailId emailId = await owner.EnqueueAsync(CreateRequest(), CancellationToken.None);
        MailRelayOutboxMessage first = Assert.Single(await owner.ClaimOutboxBatchAsync(CancellationToken.None));
        Assert.True(await owner.RenewOutboxClaimAsync(first.Id, first.AttemptCount, CancellationToken.None));
        Assert.Empty(await peer.ClaimOutboxBatchAsync(CancellationToken.None));

        await ExpireOutboxAsync(dataSource, first.Id);
        Assert.False(await owner.RenewOutboxClaimAsync(first.Id, first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            owner.MarkOutboxPublishedAsync(first.Id, first.AttemptCount, CancellationToken.None));

        IReadOnlyList<MailRelayOutboxMessage>[] batches = await Task.WhenAll(
            owner.ClaimOutboxBatchAsync(CancellationToken.None), peer.ClaimOutboxBatchAsync(CancellationToken.None));
        MailRelayOutboxMessage second = Assert.Single(batches.SelectMany(batch => batch));
        Assert.Equal(first with { AttemptCount = first.AttemptCount + 1 }, second);
        Assert.Equal(emailId, second.EmailId);
        Assert.False(await owner.RenewOutboxClaimAsync(first.Id, first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            owner.MarkOutboxPublishedAsync(first.Id, first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            owner.MarkOutboxFailedAsync(first.Id, first.AttemptCount, "late failure", CancellationToken.None));
        await peer.MarkOutboxPublishedAsync(second.Id, second.AttemptCount, CancellationToken.None);
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            peer.MarkOutboxFailedAsync(second.Id, second.AttemptCount, "duplicate failure", CancellationToken.None));
        Assert.Equal("published", await GetScalarAsync<string>(dataSource,
            "select status from mailrelay_outbox_messages where id = @id", first.Id.Value));
        Assert.Empty(await owner.ClaimOutboxBatchAsync(CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task ExpiredFinalOutboxAttempt_IsClosedWithoutClaimingTheEmail() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource, maxAttempts: 1);
        QueuedEmailId emailId = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        MailRelayOutboxMessage first = Assert.Single(await store.ClaimOutboxBatchAsync(CancellationToken.None));

        await ExpireOutboxAsync(dataSource, first.Id);
        Assert.Empty(await store.ClaimOutboxBatchAsync(CancellationToken.None));
        Assert.True(await GetScalarAsync<bool>(dataSource, """
            select status = 'failed' and locked_at_utc is null and attempt_count = 1 and last_error is not null
            from mailrelay_outbox_messages where id = @id
            """, first.Id.Value));
        Assert.Equal(emailId, Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None)).Id);
    }

    private static IngestMailEventRequest MapHardBounce() {
        var payload = new MailgunWebhookHttpRequest(new MailgunEventDataHttpRequest(
            "failed", "recipient@example.invalid", "bounce-1", "permanent", "mailbox unavailable"));
        Assert.True(payload.TryMapToDeliveryEvent(out IngestMailEventRequest? mapped, out string? error), error);
        Assert.NotNull(mapped);
        Assert.Equal("bounce-1", mapped.ProviderEventId);
        return mapped;
    }

    private static async Task ExpireOutboxAsync(NpgsqlDataSource dataSource, MailRelayOutboxId id) {
        NpgsqlCommand expire = dataSource.CreateCommand(
            "update mailrelay_outbox_messages set locked_at_utc = now() - interval '1 hour' where id = @id");
        await using (expire.ConfigureAwait(false)) {
            expire.Parameters.AddWithValue("id", id.Value);
            Assert.Equal(1, await expire.ExecuteNonQueryAsync().ConfigureAwait(false));
        }
    }
}
