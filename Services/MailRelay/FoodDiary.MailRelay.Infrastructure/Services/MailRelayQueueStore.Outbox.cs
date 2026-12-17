using Npgsql;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed partial class MailRelayQueueStore {
    public async Task<IReadOnlyList<MailRelayOutboxMessage>> ClaimOutboxBatchAsync(CancellationToken cancellationToken) {
        const string sql = """
            with due as (
                select id, attempt_count >= @maxAttempts as exhausted
                from mailrelay_outbox_messages
                where (status in ('pending', 'retry') and available_at_utc <= now())
                   or (status = 'processing' and locked_at_utc <= now() - make_interval(secs => @lockTimeoutSeconds))
                order by available_at_utc, created_at_utc, id
                limit @batchSize
                for update skip locked
            ), transitioned as (
                update mailrelay_outbox_messages outbox
                set status = case when due.exhausted then 'failed' else 'processing' end,
                    locked_at_utc = case when due.exhausted then null else now() end,
                    attempt_count = case when due.exhausted then outbox.attempt_count else outbox.attempt_count + 1 end,
                    last_error = case when due.exhausted then 'Attempt limit reached. Publication outcome unknown.'
                                      else outbox.last_error end
                from due
                where outbox.id = due.id
                returning outbox.id, outbox.email_id, outbox.attempt_count, outbox.status
            )
            select id, email_id, attempt_count from transitioned where status = 'processing';
            """;

        return await _executor.QueryAsync(
            sql,
            command => {
                command.Parameters.AddWithValue("batchSize", _queueOptions.BatchSize);
                command.Parameters.AddWithValue("maxAttempts", _queueOptions.MaxAttempts);
                command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
            },
            async (reader, token) => {
                var result = new List<MailRelayOutboxMessage>();
                while (await reader.ReadAsync(token)) {
                    result.Add(MailRelayQueueRowMapper.ReadOutboxMessage(reader));
                }

                return result;
            },
            cancellationToken);
    }

    // The same owner check protects pre-publication renewal and both terminal writes.
    private const string OutboxOwnerPredicate = """
        where id = @id and status = 'processing' and attempt_count = @attemptCount
          and locked_at_utc > now() - make_interval(secs => @lockTimeoutSeconds)
        """;

    public async Task<bool> RenewOutboxClaimAsync(MailRelayOutboxId id, int attemptCount, CancellationToken cancellationToken) {
        const string sql = "update mailrelay_outbox_messages set locked_at_utc = now() " + OutboxOwnerPredicate;
        return await _executor.ExecuteAsync(sql, command => BindOutboxClaim(command, id, attemptCount), cancellationToken) == 1;
    }

    public async Task MarkOutboxPublishedAsync(MailRelayOutboxId id, int attemptCount, CancellationToken cancellationToken) {
        const string sql = """
            update mailrelay_outbox_messages
            set status = 'published', published_at_utc = now(), locked_at_utc = null, last_error = null
            """ + " " + OutboxOwnerPredicate;

        if (await _executor.ExecuteAsync(sql, command => BindOutboxClaim(command, id, attemptCount), cancellationToken) != 1) {
            throw new MailRelayClaimLostException();
        }
        MailRelayTelemetry.RecordOutboxEvent("published");
    }

    public async Task MarkOutboxFailedAsync(MailRelayOutboxId id, int attemptCount, string error, CancellationToken cancellationToken) {
        bool shouldRetry = attemptCount < _queueOptions.MaxAttempts;
        DateTimeOffset? nextAvailableAt = shouldRetry
            ? timeProvider.GetUtcNow().Add(ComputeBackoff(attemptCount))
            : null;

        const string sql = """
            update mailrelay_outbox_messages
            set status = @status, available_at_utc = coalesce(@availableAtUtc, available_at_utc),
                locked_at_utc = null, last_error = @lastError
            """ + " " + OutboxOwnerPredicate;

        int updated = await _executor.ExecuteAsync(sql, command => {
            BindOutboxClaim(command, id, attemptCount);
            command.Parameters.AddWithValue("status", shouldRetry ? "retry" : "failed");
            command.Parameters.AddWithValue("availableAtUtc", (object?)nextAvailableAt ?? DBNull.Value);
            command.Parameters.AddWithValue("lastError", Truncate(error, 4000));
        }, cancellationToken);
        if (updated != 1) {
            throw new MailRelayClaimLostException();
        }
        MailRelayTelemetry.RecordOutboxEvent(shouldRetry ? "retry" : "failed");
    }

    private void BindOutboxClaim(NpgsqlCommand command, MailRelayOutboxId id, int attemptCount) {
        command.Parameters.AddWithValue("id", id.Value);
        command.Parameters.AddWithValue("attemptCount", attemptCount);
        command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
    }
}
