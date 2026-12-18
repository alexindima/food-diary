using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Services;
using Npgsql;

namespace FoodDiary.MailRelay.IntegrationTests;

public sealed partial class MailRelayQueueStoreIntegrationTests {
    [RequiresDockerFact]
    public async Task ConcurrentEnqueues_WaitingForUncommittedKey_ReturnTheWinnerAndOneOutboxEntry() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest();
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = deadline.Token;
        await using NpgsqlConnection blocker = await db.OpenConnectionAsync(token);
        await using NpgsqlTransaction transaction = await blocker.BeginTransactionAsync(token);
        await using (var gate = new NpgsqlCommand("lock table mailrelay_outbox_messages in access exclusive mode", blocker, transaction)) {
            await gate.ExecuteNonQueryAsync(token);
        }

        // A has inserted the email but cannot append to its outbox. B waits on A's unique key.
        Task<QueuedEmailId> first = store.EnqueueAsync(request, token);
        int firstPid = await WaitForWaiterAsync(db, blocker.ProcessID, token);
        Task<QueuedEmailId> second = store.EnqueueAsync(request, token);
        await WaitForWaiterAsync(db, firstPid, token);
        await transaction.CommitAsync(token);

        QueuedEmailId[] ids = await Task.WhenAll(first, second);
        Assert.NotEqual(QueuedEmailId.Empty, ids[0]);
        Assert.Equal(ids[0], ids[1]);
        Assert.Equal(ids[0], await CreateStore(db).EnqueueAsync(request, token));
        Assert.Equal(1, await CountRowsAsync(db, "mailrelay_outbound_emails"));
        Assert.Equal(1, await CountRowsAsync(db, "mailrelay_outbox_messages"));
        Assert.Equal(ids[0].Value, await GetScalarAsync<Guid>(db, "select email_id from mailrelay_outbox_messages where email_id = @id", ids[0].Value));
    }

    private static async Task<int> WaitForWaiterAsync(NpgsqlDataSource db, int blockerPid, CancellationToken cancellationToken) {
        const string sql = "select pid from pg_stat_activity where datname = current_database() and @pid = any(pg_blocking_pids(pid)) limit 1";
        NpgsqlCommand poll = db.CreateCommand(sql);
        await using (poll.ConfigureAwait(false)) {
            poll.Parameters.AddWithValue("pid", blockerPid);
            while (true) {
                if (await poll.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is int waiter) {
                    return waiter;
                }
                await Task.Delay(TimeSpan.FromMilliseconds(20), TimeProvider.System, cancellationToken).ConfigureAwait(false);
            }
        }
    }

    [RequiresDockerTheory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" \t\u2003")]
    public async Task UnkeyedEnqueues_PersistIndependentEmailsAndOutboxEntries(string? key) {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest() with { IdempotencyKey = key };
        QueuedEmailId first = await store.EnqueueAsync(request, CancellationToken.None);
        QueuedEmailId second = await store.EnqueueAsync(request with { Subject = "Other", To = ["other@example.test"] }, CancellationToken.None);

        Assert.NotEqual(first, second);
        const string keyAbsent = "select idempotency_key is null from mailrelay_outbound_emails where id = @id";
        Assert.True(await GetScalarAsync<bool>(db, keyAbsent, first.Value));
        Assert.True(await GetScalarAsync<bool>(db, keyAbsent, second.Value));
        Assert.Equal(2, await CountRowsAsync(db, "mailrelay_outbound_emails"));
        Assert.Equal(2, await CountRowsAsync(db, "mailrelay_outbox_messages"));
    }

    [RequiresDockerFact]
    public async Task OpaqueEnqueueKeys_PreserveMeaningfulWhitespace() {
        fixture.EnsureAvailable();
        await using NpgsqlDataSource db = await CreateDataSourceAsync();
        MailRelayQueueStore store = CreateStore(db);
        RelayEmailMessageRequest request = CreateRequest() with { IdempotencyKey = " key " };
        QueuedEmailId first = await store.EnqueueAsync(request, CancellationToken.None);
        QueuedEmailId second = await store.EnqueueAsync(request with { IdempotencyKey = "key" }, CancellationToken.None);
        Assert.NotEqual(first, second);
        Assert.Equal(first, await store.EnqueueAsync(request, CancellationToken.None));
        Assert.Equal(" key ", await GetScalarAsync<string>(db, "select idempotency_key from mailrelay_outbound_emails where id = @id", first.Value));
    }
}
