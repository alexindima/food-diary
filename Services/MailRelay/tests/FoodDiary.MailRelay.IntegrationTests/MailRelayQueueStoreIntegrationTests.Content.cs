using FoodDiary.MailRelay.Application.Emails.Models;
using FoodDiary.MailRelay.Application.Emails.Services;
using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Services;
using Npgsql;

namespace FoodDiary.MailRelay.IntegrationTests;

public sealed partial class MailRelayQueueStoreIntegrationTests {
    [RequiresDockerTheory]
    [InlineData("account_created", "sent")]
    [InlineData("email_login_code", "sent")]
    [InlineData("password_reset", "suppressed")]
    [InlineData("email_verification", "failed")]
    [InlineData("other", "sent")]
    [InlineData("future_template", "failed")]
    public async Task TerminalMessage_DiscardsPrivateContentAndPreservesReplayIdentity(string purpose, string outcome) {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest() with { Purpose = purpose };
        QueuedEmailId id = await store.EnqueueAsync(request, CancellationToken.None);
        var journal = new MailRelayJournalReader(db);
        OutgoingEmailJournalEntry pending = Assert.Single((await journal.GetPageAsync(
            1, 1, purpose, status: null, recipient: null, CancellationToken.None)).Items);
        Assert.Multiple(
            () => Assert.True(pending.ContentHidden),
            () => Assert.Empty(pending.Subject),
            () => Assert.Null(pending.TextBody));
        QueuedEmailMessage message = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        switch (outcome) {
            case "sent":
                await store.MarkSentAsync(id, message.AttemptCount, CancellationToken.None);
                break;
            case "suppressed":
                await store.MarkSuppressedAsync(id, message.AttemptCount, request.To, CancellationToken.None);
                break;
            case "failed":
                await store.MarkFailedAttemptAsync(new QueuedEmailFailureDecision(
                    id, message.AttemptCount, QueuedEmailProcessingState.Failed, "permanent"), CancellationToken.None);
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(outcome));
        }

        Assert.Equal(id, await CreateStore(db).EnqueueAsync(request, CancellationToken.None));
        Assert.Equal(1, await CountRowsAsync(db, "mailrelay_outbox_messages"));
        Assert.Equal(outcome, await GetScalarAsync<string>(db, "select status from mailrelay_outbound_emails where id = @id", id.Value));
        await AssertPrivateContentErasedAsync(db, id);
    }

    [RequiresDockerTheory]
    [InlineData("bug_report_received")]
    [InlineData("admin_mail_reply")]
    public async Task TerminalMessage_RetainsOnlyOperatorVisibleContent(string purpose) {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest() with { Purpose = purpose };
        QueuedEmailId id = await store.EnqueueAsync(request, CancellationToken.None);
        QueuedEmailMessage message = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        await store.MarkSentAsync(id, message.AttemptCount, CancellationToken.None);

        var journal = new MailRelayJournalReader(db);
        OutgoingEmailJournalEntry entry = Assert.Single((await journal.GetPageAsync(
            1, 1, purpose, "sent", recipient: null, CancellationToken.None)).Items);
        Assert.False(entry.ContentHidden);
        Assert.Equal(request.TextBody, entry.TextBody);
        Assert.Equal(request.Subject, entry.Subject);
        Assert.Empty(await GetScalarAsync<string>(db, "select html_body from mailrelay_outbound_emails where id = @id", id.Value));
    }

    [RequiresDockerFact]
    public async Task PrivateContent_SurvivesRetryAndStaleWorkerUntilCurrentAttemptCompletes() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest() with { Purpose = "password_reset" };
        QueuedEmailId id = await store.EnqueueAsync(request, CancellationToken.None);
        QueuedEmailMessage first = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        await store.MarkFailedAttemptAsync(new QueuedEmailFailureDecision(
            id, first.AttemptCount, QueuedEmailProcessingState.Retry, "transient"), CancellationToken.None);
        await using (NpgsqlCommand due = db.CreateCommand("update mailrelay_outbound_emails set available_at_utc = now() where id = @id")) {
            due.Parameters.AddWithValue("id", id.Value);
            await due.ExecuteNonQueryAsync();
        }

        QueuedEmailMessage second = Assert.Single(await store.ClaimDueBatchAsync(CancellationToken.None));
        Assert.Equal(request.Subject, second.Subject);
        Assert.Equal(request.HtmlBody, second.HtmlBody);
        Assert.Equal(request.TextBody, second.TextBody);
        await Assert.ThrowsAsync<MailRelayClaimLostException>(() => store.MarkSentAsync(id, first.AttemptCount, CancellationToken.None));
        Assert.Equal(request.HtmlBody, await GetScalarAsync<string>(db, "select html_body from mailrelay_outbound_emails where id = @id", id.Value));
        await store.MarkSentAsync(id, second.AttemptCount, CancellationToken.None);
        await AssertPrivateContentErasedAsync(db, id);
    }

    private static async Task AssertPrivateContentErasedAsync(NpgsqlDataSource db, QueuedEmailId id) {
        const string sql = """
            select subject = '' and html_body = '' and text_body is null
            from mailrelay_outbound_emails where id = @id;
            """;
        Assert.True(await GetScalarAsync<bool>(db, sql, id.Value).ConfigureAwait(false));
    }
}
