using FoodDiary.MailRelay.Application.Emails.Models;
using FoodDiary.MailRelay.Domain.DeliveryEvents;
using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Services;
using Npgsql;

namespace FoodDiary.MailRelay.IntegrationTests;

public sealed partial class MailRelayQueueStoreIntegrationTests {
    [RequiresDockerFact]
    public async Task MessageDetails_UsesOneConnectionAndOnlyActiveDistinctSuppressions() {
        fixture.EnsureAvailable();
        var settings = new NpgsqlConnectionStringBuilder(await fixture.CreateIsolatedDatabaseAsync()) { MaxPoolSize = 1, Timeout = 3 };
        await using var db = NpgsqlDataSource.Create(settings.ConnectionString);
        MailRelayQueueStore store = CreateStore(db);
        await store.EnsureSchemaAsync(CancellationToken.None);
        QueuedEmailId id = await store.EnqueueAsync(CreateRequest() with {
            To = ["z@example.test", "allowed@example.test", " A@example.test ", "a@EXAMPLE.test", "expired@example.test"],
        }, CancellationToken.None);
        foreach (string email in new[] { "a@example.test", "z@example.test", "unrelated@example.test" }) {
            await store.UpsertSuppressionAsync(new CreateSuppressionRequest(email, "manual", "test"), CancellationToken.None);
        }
        await store.UpsertSuppressionAsync(new CreateSuppressionRequest(
            "expired@example.test", "manual", "test", DateTimeOffset.UnixEpoch), CancellationToken.None);

        MailRelayMessageDetails? details = await store.GetMessageDetailsAsync(id, CancellationToken.None);
        Assert.NotNull(details);
        Assert.Equal(id.Value, details.Id);
        Assert.Equal(["a@example.test", "z@example.test"], details.SuppressedRecipients);
        Assert.True(await store.RemoveSuppressionAsync("a@example.test", CancellationToken.None));
        Assert.Equal(["z@example.test"], (await store.GetMessageDetailsAsync(id, CancellationToken.None))!.SuppressedRecipients);
    }

    [RequiresDockerTheory]
    [InlineData("journal")]
    [InlineData("suppressions")]
    [InlineData("events")]
    public async Task PageSnapshot_ConcurrentCommitDuringCountPreservesRowsAndTotals(string page) {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = deadline.Token;
        await store.EnqueueAsync(CreateRequest(), token);
        await store.RecordDeliveryEventAsync(new IngestMailEventRequest("bounce", "user@example.com", "test"),
            "hard-bounce", token);

        // A volatile view predicate pauses the first SELECT after its snapshot has been taken.
        // The writer uses the underlying tables so it never waits for the reader's advisory lock.
        const string gate = """
            create function pause_page() returns boolean language sql volatile as
                'select pg_advisory_xact_lock(154601); select true;';
            alter table mailrelay_outbound_emails rename to underlying_emails;
            create view mailrelay_outbound_emails as select * from underlying_emails where pause_page();
            alter table mailrelay_suppressions rename to underlying_suppressions;
            create view mailrelay_suppressions as select * from underlying_suppressions where pause_page();
            alter table mailrelay_delivery_events rename to underlying_events;
            create view mailrelay_delivery_events as select * from underlying_events where pause_page();
            """;
        await using (NpgsqlCommand setup = db.CreateCommand(gate)) {
            await setup.ExecuteNonQueryAsync(token);
        }

        await using NpgsqlConnection writer = await db.OpenConnectionAsync(token);
        await using NpgsqlTransaction transaction = await writer.BeginTransactionAsync(token);
        await using (var block = new NpgsqlCommand("select pg_advisory_xact_lock(154601)", writer, transaction)) {
            await block.ExecuteNonQueryAsync(token);
        }

        Task<(long Count, int Rows, long SummaryCount)> reading = ReadRelayPageAsync(page, db, store, token);
        await WaitForWaiterAsync(db, writer.ProcessID, token);
        const string advance = """
            update underlying_emails set status = 'sent';
            delete from underlying_suppressions;
            delete from underlying_events;
            """;
        await using (var change = new NpgsqlCommand(advance, writer, transaction)) {
            await change.ExecuteNonQueryAsync(token);
        }
        await transaction.CommitAsync(token);

        Assert.Equal((1L, 1, 1L), await reading);
        Assert.Equal((0L, 0, 0L), await ReadRelayPageAsync(page, db, store, token));
    }

    private static async Task<(long Count, int Rows, long SummaryCount)> ReadRelayPageAsync(
        string page, NpgsqlDataSource db, MailRelayQueueStore store, CancellationToken cancellationToken) {
        switch (page) {
            case "journal":
                OutgoingEmailJournalPage journal = await new MailRelayJournalReader(db).GetPageAsync(
                    1, 10, purpose: null, "pending", recipient: null, cancellationToken).ConfigureAwait(false);
                return (journal.TotalItems, journal.Items.Count, journal.StatusCounts!.GetValueOrDefault("pending"));
            case "suppressions":
                MailRelayPage<MailRelaySuppressionEntry> suppressions = await store.GetSuppressionsPageAsync(
                    email: null, 1, 10, cancellationToken).ConfigureAwait(false);
                return (suppressions.TotalItems, suppressions.Data.Count, suppressions.TotalPages);
            case "events":
                MailRelayPage<MailRelayDeliveryEventEntry> events = await store.GetDeliveryEventsPageAsync(
                    email: null, 1, 10, cancellationToken).ConfigureAwait(false);
                return (events.TotalItems, events.Data.Count, events.TotalPages);
            default:
                throw new ArgumentOutOfRangeException(nameof(page));
        }
    }
}
