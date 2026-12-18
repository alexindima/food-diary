using FoodDiary.MailRelay.Application.Emails.Services;
using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.MailRelay.Application.Emails.Models;
using FoodDiary.MailRelay.Application.Queue.Models;
using FoodDiary.MailRelay.Domain.DeliveryEvents;
using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Options;
using FoodDiary.MailRelay.Infrastructure.Services;
using FoodDiary.MailRelay.IntegrationTests.TestInfrastructure;
using Npgsql;

namespace FoodDiary.MailRelay.IntegrationTests;

[Collection("mailrelay-environment")]
[ExcludeFromCodeCoverage]
public sealed partial class MailRelayQueueStoreIntegrationTests(MailRelayEnvironmentFixture fixture) {
    [RequiresDockerFact]
    public async Task ReclaimedMessage_RejectsEveryStaleAcknowledgementAndRetry() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        Guid id = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        QueuedEmailMessage first = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        Assert.True(await store.RenewClaimAsync(new QueuedEmailId(id), first.AttemptCount, CancellationToken.None));
        await using (NpgsqlCommand expire = dataSource.CreateCommand("update mailrelay_outbound_emails set locked_at_utc = now() - interval '1 hour' where id = @id")) {
            expire.Parameters.AddWithValue("id", id);
            await expire.ExecuteNonQueryAsync();
        }
        QueuedEmailMessage second = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        Assert.Equal(first.AttemptCount + 1, second.AttemptCount);
        Assert.False(await store.RenewClaimAsync(new QueuedEmailId(id), first.AttemptCount, CancellationToken.None));
        await store.MarkSentAsync(new QueuedEmailId(id), second.AttemptCount, CancellationToken.None);
        long outboxCount = await CountRowsAsync(dataSource, "mailrelay_outbox_messages");
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            store.MarkSentAsync(new QueuedEmailId(id), first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            store.MarkSuppressedAsync(new QueuedEmailId(id), first.AttemptCount, ["blocked@example.com"], CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() =>
            store.MarkFailedAttemptAsync(new QueuedEmailFailureDecision((QueuedEmailId)id, first.AttemptCount,
                QueuedEmailProcessingState.Retry, "stale failure"), CancellationToken.None));
        Assert.Equal(QueuedEmailStatus.Sent, (await store.GetMessageDetailsAsync(new QueuedEmailId(id), CancellationToken.None))!.Status);
        Assert.Equal(outboxCount, await CountRowsAsync(dataSource, "mailrelay_outbox_messages"));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ExpiredFinalAttempt_IsClosedWithoutAnotherDeliveryAsync(bool recoverById) {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource, maxAttempts: 1);
        QueuedEmailId id = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        QueuedEmailMessage? first = await store.TryClaimMessageByIdAsync(id, CancellationToken.None);
        Assert.NotNull(first);
        Assert.Equal(1, first.AttemptCount);
        Assert.Null(await store.TryClaimMessageByIdAsync(id, CancellationToken.None));
        Assert.True(await store.RenewClaimAsync(id, first.AttemptCount, CancellationToken.None));

        await using (NpgsqlCommand expire = dataSource.CreateCommand("update mailrelay_outbound_emails set locked_at_utc = now() - interval '1 hour' where id = @id")) {
            expire.Parameters.AddWithValue("id", id.Value);
            await expire.ExecuteNonQueryAsync();
        }

        // Persisted budgets survive changes to the current worker configuration.
        MailRelayQueueStore replacement = CreateStore(dataSource, maxAttempts: 5);
        QueuedEmailId other = await replacement.EnqueueAsync(CreateRequest(), CancellationToken.None);
        if (recoverById) {
            Assert.Null(await replacement.TryClaimMessageByIdAsync(id, CancellationToken.None));
            Assert.Equal(QueuedEmailStatus.Pending, (await replacement.GetMessageDetailsAsync(other, CancellationToken.None))!.Status);
        } else {
            QueuedEmailMessage eligible = Assert.Single(await replacement.ClaimDueBatchAsync(CancellationToken.None));
            Assert.Equal(other, eligible.Id);
        }

        MailRelayMessageDetails? final = await replacement.GetMessageDetailsAsync(id, CancellationToken.None);
        Assert.NotNull(final);
        Assert.Multiple(
            () => Assert.Equal(QueuedEmailStatus.Failed, final.Status),
            () => Assert.Equal(1, final.AttemptCount),
            () => Assert.Null(final.LockedAtUtc),
            () => Assert.Null(final.SentAtUtc),
            () => Assert.Contains("outcome unknown", final.LastError, StringComparison.Ordinal));
        Assert.Null(await replacement.TryClaimMessageByIdAsync(id, CancellationToken.None));
        Assert.False(await store.RenewClaimAsync(id, first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() => store.MarkSentAsync(id, first.AttemptCount, CancellationToken.None));
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() => store.MarkFailedAttemptAsync(
            new QueuedEmailFailureDecision(id, first.AttemptCount, QueuedEmailProcessingState.Retry, "late retry"), CancellationToken.None));
        Assert.Equal(2, await CountRowsAsync(dataSource, "mailrelay_outbox_messages"));
        await AssertPrivateContentErasedAsync(dataSource, id);
    }

    [RequiresDockerFact]
    public async Task EnqueueClaimAndMarkSentAsync_UpdatesMessageLifecycle() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        Guid id = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);

        IReadOnlyList<QueuedEmailMessage> claimed = await store.ClaimDueBatchAsync(CancellationToken.None);
        Assert.Single(claimed);
        Assert.Equal(id, claimed[0].Id);
        Assert.Equal(1, claimed[0].AttemptCount);

        await store.MarkSentAsync(new QueuedEmailId(id), claimed[0].AttemptCount, CancellationToken.None);

        MailRelayMessageDetails? details = await store.GetMessageDetailsAsync(new QueuedEmailId(id), CancellationToken.None);
        Assert.NotNull(details);
        Assert.Equal(QueuedEmailStatus.Sent, details.Status);
        Assert.NotNull(details.SentAtUtc);
    }

    [RequiresDockerFact]
    public async Task EmptyQueueQueries_ReturnEmptyResults() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        Assert.Empty(await store.ClaimDueBatchAsync(CancellationToken.None));
        Assert.Empty(await store.ClaimOutboxBatchAsync(CancellationToken.None));
        Assert.Null(await store.TryClaimMessageByIdAsync(new QueuedEmailId(Guid.NewGuid()), CancellationToken.None));
        Assert.Null(await store.GetMessageDetailsAsync(new QueuedEmailId(Guid.NewGuid()), CancellationToken.None));
        Assert.Empty(await store.GetDeliveryEventsAsync(email: null, CancellationToken.None));
        Assert.Empty(await store.GetSuppressionsAsync(email: null, CancellationToken.None));
        Assert.False(await store.RemoveSuppressionAsync("missing@example.com", CancellationToken.None));
    }

    [Fact]
    public async Task JournalFiltersAndRedactsWhileQueuePreservesReplyMetadata() {
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        var request = new RelayEmailMessageRequest("no-reply@example.com", "FoodDiary", ["reporter@example.com"], "Received", "<p>Received</p>", "Received",
            IdempotencyKey: "ack-test", Purpose: "bug_report_received", ReplyTo: "bugs@example.com", InReplyTo: "original@example.com", AutoSubmitted: true);
        Guid id = await store.EnqueueAsync(request, CancellationToken.None);
        Assert.Equal(id, await store.EnqueueAsync(request, CancellationToken.None));
        await store.EnqueueAsync(request with { IdempotencyKey = "reset-test", Purpose = "password_reset", Subject = "secret-token", TextBody = "secret-password", HtmlBody = "<p>secret-password</p>" }, CancellationToken.None);
        var journal = new MailRelayJournalReader(dataSource);
        OutgoingEmailJournalPage reset = await journal.GetPageAsync(1, 50, "password_reset", status: null, "reporter@example.com", CancellationToken.None);
        Assert.Equal(1, reset.TotalItems);
        Assert.True(reset.Items[0].ContentHidden);
        Assert.Null(reset.Items[0].TextBody);
        Assert.Empty(reset.Items[0].Subject);
        OutgoingEmailJournalPage acknowledgements = await journal.GetPageAsync(1, 50, "bug_report_received", "pending", recipient: null, CancellationToken.None);
        Assert.Single(acknowledgements.Items);
        Assert.Equal("Received", acknowledgements.Items[0].TextBody);
        QueuedEmailMessage? queued = await store.TryClaimMessageByIdAsync(new QueuedEmailId(id), CancellationToken.None);
        Assert.NotNull(queued);
        RelayEmailMessageRequest delivery = QueuedEmail.FromPersistence(queued).ToSubmissionRequest();
        Assert.Equal("bugs@example.com", delivery.ReplyTo);
        Assert.Equal("original@example.com", delivery.InReplyTo);
        Assert.True(delivery.AutoSubmitted);
        Assert.Equal("bug_report_received", delivery.Purpose);
        OutgoingEmailJournalPage sent = await journal.GetPageAsync(1, 1, purpose: null, "sent", "reporter@example.com", CancellationToken.None);
        Assert.Empty(sent.Items);
        Assert.Equal(0, sent.TotalItems);
        Assert.NotNull(sent.StatusCounts);
        Assert.Equal(2, sent.StatusCounts.Values.Sum());
        OutgoingEmailJournalPage firstByPurpose = await journal.GetPageAsync(1, 1, purpose: null, status: null,
            "reporter@example.com", CancellationToken.None, sort: "purpose-asc");
        OutgoingEmailJournalPage secondByPurpose = await journal.GetPageAsync(2, 1, purpose: null, status: null,
            "reporter@example.com", CancellationToken.None, sort: "purpose-asc");
        Assert.Equal("bug_report_received", Assert.Single(firstByPurpose.Items).Purpose);
        Assert.Equal("password_reset", Assert.Single(secondByPurpose.Items).Purpose);

        const string source = "source-message-id";
        RelayEmailMessageRequest replyRequest = request with {
            To = ["customer@example.com"],
            IdempotencyKey = "manual-reply-test",
            Purpose = "admin_mail_reply",
            FromAddress = "feedback@example.com",
            Subject = "Re: Feedback",
            TextBody = "Thanks",
            CorrelationId = source,
            ReplyTo = null,
            AutoSubmitted = false,
        };
        Guid replyId = await store.EnqueueAsync(replyRequest, CancellationToken.None);
        Assert.Equal(replyId, await store.EnqueueAsync(replyRequest, CancellationToken.None));
        OutgoingEmailJournalPage replies = await journal.GetPageAsync(1, 50, "admin_mail_reply", status: null, recipient: null,
            CancellationToken.None, correlationId: source);
        OutgoingEmailJournalEntry reply = Assert.Single(replies.Items);
        Assert.Equal(replyId, reply.Id);
        Assert.False(reply.ContentHidden);
        Assert.Equal("Re: Feedback", reply.Subject);
        Assert.Equal("Thanks", reply.TextBody);
    }

    [Fact]
    public void QueueRowMapper_ConvertsTimestampsAndNormalizesEmail() {
        var dateTimeOffset = new DateTimeOffset(2026, 1, 2, 3, 4, 5, TimeSpan.FromHours(1));
        var dateTime = new DateTime(2026, 1, 2, 3, 4, 5, DateTimeKind.Unspecified);

        Assert.Equal(dateTimeOffset.ToUniversalTime(), MailRelayQueueRowMapper.ToDateTimeOffset(dateTimeOffset));
        Assert.Equal(DateTimeKind.Utc, MailRelayQueueRowMapper.ToDateTimeOffset(dateTime).UtcDateTime.Kind);
        Assert.Equal("user@example.com", MailRelayQueueRowMapper.NormalizeEmail(" USER@Example.COM "));
        Assert.Null(MailRelayQueueRowMapper.NormalizeEmail(" "));
        Assert.Throws<InvalidOperationException>(() => MailRelayQueueRowMapper.ToDateTimeOffset("unexpected"));
    }

    [RequiresDockerFact]
    public async Task MarkFailedAttemptAsync_WhenDecisionIsRetry_StoresRetryStateAndError() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        Guid id = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        QueuedEmailMessage message = (await store.ClaimDueBatchAsync(CancellationToken.None)).Single();

        await store.MarkFailedAttemptAsync(
            new QueuedEmailFailureDecision((QueuedEmailId)id, message.AttemptCount, QueuedEmailProcessingState.Retry, "SMTP failed"),
            CancellationToken.None);

        MailRelayMessageDetails? details = await store.GetMessageDetailsAsync(new QueuedEmailId(id), CancellationToken.None);
        Assert.NotNull(details);
        Assert.Equal(QueuedEmailStatus.Retry, details.Status);
        Assert.Contains("SMTP failed", details.LastError, StringComparison.Ordinal);
    }

    [RequiresDockerFact]
    public async Task EnqueueAsync_WhenIdempotencyKeyAlreadyExists_DoesNotCreateAnotherOutboxMessage() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        RelayEmailMessageRequest request = CreateRequest();

        Guid firstId = await store.EnqueueAsync(request, CancellationToken.None);
        Guid secondId = await store.EnqueueAsync(request, CancellationToken.None);

        Assert.Equal(firstId, secondId);
        Assert.Equal(1, await CountRowsAsync(dataSource, "mailrelay_outbox_messages"));
    }

    [RequiresDockerFact]
    public async Task EnqueueAsync_WhenRequestIsInvalid_ThrowsBeforeOpeningConnection() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        await Assert.ThrowsAsync<ArgumentException>(() => store.EnqueueAsync(
            CreateRequest() with { FromAddress = " " },
            CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => store.EnqueueAsync(
            CreateRequest() with { Subject = " " },
            CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => store.EnqueueAsync(
            CreateRequest() with { HtmlBody = " " },
            CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.EnqueueAsync(
            CreateRequest() with { To = [] },
            CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task Outbox_WhenPublishFails_IsMarkedForRetry() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        MailRelayOutboxMessage outboxMessage = (await store.ClaimOutboxBatchAsync(CancellationToken.None)).Single();

        await store.MarkOutboxFailedAsync(outboxMessage.Id, outboxMessage.AttemptCount, "publish failed", CancellationToken.None);

        Assert.Equal("retry", await GetScalarAsync<string>(dataSource, "select status from mailrelay_outbox_messages where id = @id", outboxMessage.Id.Value));
        Assert.Equal("publish failed", await GetScalarAsync<string>(dataSource, "select last_error from mailrelay_outbox_messages where id = @id", outboxMessage.Id.Value));
    }

    [RequiresDockerFact]
    public async Task Outbox_WhenPublishFailsAtMaxAttempts_IsMarkedFailedAndNotClaimedAgain() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource, maxAttempts: 1);
        await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        MailRelayOutboxMessage outboxMessage = (await store.ClaimOutboxBatchAsync(CancellationToken.None)).Single();

        await store.MarkOutboxFailedAsync(outboxMessage.Id, outboxMessage.AttemptCount, "publish failed", CancellationToken.None);

        Assert.Equal("failed", await GetScalarAsync<string>(dataSource, "select status from mailrelay_outbox_messages where id = @id", outboxMessage.Id.Value));
        Assert.Empty(await store.ClaimOutboxBatchAsync(CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task InboxClaim_WhenMessageIsProcessed_ReturnsDuplicateOnSecondClaim() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        MailRelayInboxClaimResult first = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);
        await store.MarkInboxProcessedAsync(first.InboxId, CancellationToken.None);
        MailRelayInboxClaimResult second = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);

        Assert.True(first.Claimed);
        Assert.False(second.Claimed);
        Assert.Equal(first.InboxId, second.InboxId);
    }

    [RequiresDockerFact]
    public async Task InboxClaim_WhenProcessingLeaseIsFresh_DoesNotAllowConcurrentClaim() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        MailRelayInboxClaimResult first = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);
        MailRelayInboxClaimResult second = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);

        Assert.True(first.Claimed);
        Assert.False(second.Claimed);
        Assert.Equal(first.InboxId, second.InboxId);
    }

    [RequiresDockerFact]
    public async Task InboxClaim_WhenFirstClaimsRace_AllReturnOneIdentityAndOnlyOneClaimSucceeds() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        MailRelayInboxClaimResult[] claims = await Task.WhenAll(Enumerable.Range(0, 8)
            .Select(_ => store.TryClaimInboxMessageAsync("concurrent-consumer", "concurrent-message-key", CancellationToken.None)));

        Assert.Single(claims, static claim => claim.Claimed);
        Assert.Single(claims.Select(static claim => claim.InboxId).Distinct());
    }

    [RequiresDockerFact]
    public async Task InboxClaim_WhenMessageFails_CanBeClaimedAgainWithLastErrorStored() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        MailRelayInboxClaimResult first = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);
        await store.MarkInboxFailedAsync(first.InboxId, "failed once", CancellationToken.None);
        MailRelayInboxClaimResult second = await store.TryClaimInboxMessageAsync("consumer", "message-key", CancellationToken.None);

        Assert.True(first.Claimed);
        Assert.True(second.Claimed);
        Assert.Equal(first.InboxId, second.InboxId);
        Assert.Equal("failed once", await GetScalarAsync<string>(dataSource, "select last_error from mailrelay_inbox_messages where id = @id", first.InboxId));
    }

    [RequiresDockerFact]
    public async Task GetStatsAsync_ReturnsCountsByQueueStatus() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        Guid sentId = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        Guid suppressedId = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);
        Guid retryId = await store.EnqueueAsync(CreateRequest(), CancellationToken.None);

        IReadOnlyList<QueuedEmailMessage> claimed = await store.ClaimDueBatchAsync(CancellationToken.None);
        await store.MarkSentAsync(new QueuedEmailId(sentId), claimed.Single(message => message.Id == sentId).AttemptCount, CancellationToken.None);
        await store.MarkSuppressedAsync(new QueuedEmailId(suppressedId), claimed.Single(message => message.Id == suppressedId).AttemptCount, ["blocked@example.com"], CancellationToken.None);
        QueuedEmailMessage retryMessage = claimed.Single(message => message.Id == retryId);
        await store.MarkFailedAttemptAsync(
            new QueuedEmailFailureDecision((QueuedEmailId)retryId, retryMessage.AttemptCount, QueuedEmailProcessingState.Retry, "retry"),
            CancellationToken.None);

        MailRelayQueueStats stats = await store.GetStatsAsync(CancellationToken.None);

        Assert.Equal(1, stats.RetryCount);
        Assert.Equal(1, stats.SentCount);
        Assert.Equal(1, stats.SuppressedCount);
    }

    [RequiresDockerFact]
    public async Task EnsureSchemaAsync_RecordsAppliedSchemaVersions() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();

        Assert.Equal(4, await CountRowsAsync(dataSource, "mailrelay_schema_versions"));
    }

    [RequiresDockerFact]
    public async Task SuppressionsAndDeliveryEvents_AreStoredAndQueried() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        await store.UpsertSuppressionAsync(
            new CreateSuppressionRequest("USER@Example.COM", "hard-bounce", "test"),
            CancellationToken.None);
        IReadOnlyList<MailRelaySuppressionEntry> suppressions = await store.GetSuppressionsAsync("user@example.com", CancellationToken.None);
        Assert.Single(suppressions);
        Assert.Equal("user@example.com", suppressions[0].Email);

        MailRelayDeliveryEventEntry deliveryEvent = await store.RecordDeliveryEventAsync(
            new IngestMailEventRequest("bounce", "user@example.com", "test", "hard", "provider-id", "hard-bounce"),
            "hard-bounce",
            CancellationToken.None);
        IReadOnlyList<MailRelayDeliveryEventEntry> deliveryEvents = await store.GetDeliveryEventsAsync("user@example.com", CancellationToken.None);

        Assert.Equal("bounce", deliveryEvent.EventType);
        Assert.Single(deliveryEvents);
        Assert.Equal("hard", deliveryEvents[0].Classification);

        Assert.True(await store.RemoveSuppressionAsync("user@example.com", CancellationToken.None));
        Assert.Empty(await store.GetSuppressionsAsync("user@example.com", CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task RecordDeliveryEventAsync_WhenProviderEventIsReplayed_ReturnsExistingEvent() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);
        var request = new IngestMailEventRequest(
            "bounce",
            "USER@example.com",
            "mailgun-webhook",
            "hard",
            "provider-message-1",
            "hard-bounce",
            ProviderEventId: "provider-event-1");

        MailRelayDeliveryEventEntry first = await store.RecordDeliveryEventAsync(request, "hard-bounce", CancellationToken.None);
        MailRelayDeliveryEventEntry replay = await store.RecordDeliveryEventAsync(
            request with { Email = "user@EXAMPLE.com", Reason = "replayed payload" },
            "replayed payload",
            CancellationToken.None);

        Assert.Equal(first, replay);
        Assert.Equal("hard-bounce", Assert.Single(await store.GetSuppressionsAsync(email: null, CancellationToken.None)).Reason);
        Assert.Equal(1, await CountRowsAsync(dataSource, "mailrelay_delivery_events"));
    }

    [RequiresDockerFact]
    public async Task GetSuppressedRecipientsAsync_ReturnsOnlyActiveNormalizedRecipients() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(dataSource);

        await store.UpsertSuppressionAsync(
            new CreateSuppressionRequest("BLOCKED@Example.COM", "manual", "test"),
            CancellationToken.None);
        await store.UpsertSuppressionAsync(
            new CreateSuppressionRequest("expired@example.com", "manual", "test", DateTimeOffset.UtcNow.AddMinutes(-1)),
            CancellationToken.None);

        IReadOnlyList<string> suppressed = await store.GetSuppressedRecipientsAsync(
            ["blocked@example.com", "expired@example.com", "allowed@example.com", ""],
            CancellationToken.None);

        Assert.Equal(["blocked@example.com"], suppressed);
        Assert.Empty(await store.GetSuppressedRecipientsAsync([], CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task MailRelayReadinessChecker_WhenPostgresBackendIsReady_Completes() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource dataSource = await CreateDataSourceAsync();
        var checker = new MailRelayReadinessChecker(dataSource);

        await checker.CheckReadyAsync(CancellationToken.None);
    }

    private async Task<NpgsqlDataSource> CreateDataSourceAsync() {
        string connectionString = await fixture.CreateIsolatedDatabaseAsync().ConfigureAwait(false);
        var dataSource = NpgsqlDataSource.Create(connectionString);
        await CreateStore(dataSource).EnsureSchemaAsync(CancellationToken.None).ConfigureAwait(false);
        return dataSource;
    }

    private static MailRelayQueueStore CreateStore(NpgsqlDataSource dataSource, int maxAttempts = 2) =>
        new(dataSource, MsOptions.Create(new MailRelayQueueOptions {
            BatchSize = 10,
            MaxAttempts = maxAttempts,
            BaseRetryDelaySeconds = 1,
            MaxRetryDelaySeconds = 1,
            LockTimeoutSeconds = 1,
            PollIntervalSeconds = 1,
        }), FixedTime);

    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 4, 10, 13, 0, 0, TimeSpan.Zero);
    }

    private static RelayEmailMessageRequest CreateRequest() =>
        new(
            "relay@example.com",
            "FoodDiary",
            ["user@example.com"],
            "Subject",
            "<p>Hello</p>",
            "Hello",
            "correlation",
            Guid.NewGuid().ToString("N"));

    private static async Task<long> CountRowsAsync(NpgsqlDataSource dataSource, string tableName) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync().ConfigureAwait(false);
        await using (connection.ConfigureAwait(false)) {
            var command = new NpgsqlCommand($"select count(*) from {tableName}", connection);
            return (long)(await command.ExecuteScalarAsync().ConfigureAwait(false) ?? 0L);
        }
    }

    private static async Task<T> GetScalarAsync<T>(NpgsqlDataSource dataSource, string sql, Guid id) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync().ConfigureAwait(false);
        await using (connection.ConfigureAwait(false)) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command.ConfigureAwait(false)) {
                command.Parameters.AddWithValue("id", id);
                return (T)(await command.ExecuteScalarAsync().ConfigureAwait(false)
                           ?? throw new InvalidOperationException("Query did not return a value."));
            }
        }
    }
}
