using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed partial class MailRelayQueueStore {
    private const string InsertEmailSql = """
                                              insert into mailrelay_outbound_emails (
                                                  id,
                                                  status,
                                                  from_address,
                                                  from_name,
                                                  to_recipients_json,
                                                  subject,
                                                  html_body,
                                                  text_body,
                                                  correlation_id,
                                                  idempotency_key, purpose, reply_to, in_reply_to, auto_submitted,
                                                  attempt_count,
                                                  max_attempts,
                                                  available_at_utc,
                                                  created_at_utc
                                              )
                                              values (
                                                  @id,
                                                  'pending',
                                                  @fromAddress,
                                                  @fromName,
                                                  cast(@toRecipientsJson as jsonb),
                                                  @subject,
                                                  @htmlBody,
                                                  @textBody,
                                                  @correlationId,
                                                  @idempotencyKey, @purpose, @replyTo, @inReplyTo, @autoSubmitted,
                                                  0,
                                                  @maxAttempts,
                                                  @availableAtUtc,
                                                  @createdAtUtc
                                              )
                                              on conflict (idempotency_key) where idempotency_key is not null
                                              do nothing
                                              returning id;
                                              """;
    private const string ExistingEmailSql = """
        select id from mailrelay_outbound_emails where idempotency_key = @idempotencyKey;
        """;
    private const string InsertOutboxSql = """
                                           insert into mailrelay_outbox_messages (
                                               id,
                                               email_id,
                                               status,
                                               attempt_count,
                                               available_at_utc,
                                               created_at_utc
                                           )
                                           values (
                                               @id,
                                               @emailId,
                                               'pending',
                                               0,
                                               @availableAtUtc,
                                               @createdAtUtc
                                           );
                                           """;
    // The polling worker and broker must apply the same attempt budget under the row lock.
    // Keep the last attempt number when its lease expires. A failed row here can already
    // have been accepted by SMTP, so operators need the outcome before deciding to resend.
    private const string ClaimDueSql = $"""
        with due as (
            select id, attempt_count >= max_attempts as exhausted
            from mailrelay_outbound_emails
            where (@id is null or id = @id)
              and ((status in ('pending', 'retry') and available_at_utc <= now())
                or (status = 'processing' and locked_at_utc <= now() - make_interval(secs => @lockTimeoutSeconds)))
            order by available_at_utc, created_at_utc, id
            limit @batchSize
            for update skip locked
        ), transitioned as (
            update mailrelay_outbound_emails queue
            set status = case when due.exhausted then 'failed' else 'processing' end,
                subject = case when due.exhausted then {MailRelayContentSql.JournalSubject} else queue.subject end,
                html_body = case when due.exhausted then '' else queue.html_body end,
                text_body = case when due.exhausted then {MailRelayContentSql.JournalText} else queue.text_body end,
                locked_at_utc = case when due.exhausted then null else now() end,
                attempt_count = case when due.exhausted then queue.attempt_count else queue.attempt_count + 1 end,
                last_error = case when due.exhausted then 'Attempt limit reached. Delivery outcome unknown. Verify before resending.'
                                  else queue.last_error end
            from due
            where queue.id = due.id
            returning queue.*
        )
        select id, from_address, from_name, to_recipients_json::text,
               subject, html_body, text_body, correlation_id, attempt_count, max_attempts, created_at_utc,
               null::timestamp with time zone as modified_at_utc, purpose, reply_to, in_reply_to, auto_submitted
        from transitioned
        where status = 'processing';
        """;

    public async Task<QueuedEmailId> EnqueueAsync(RelayEmailMessageRequest request, CancellationToken cancellationToken) {
        ValidateRequest(request);

        var emailId = QueuedEmailId.New();
        var outboxId = new MailRelayOutboxId(Guid.NewGuid());
        DateTimeOffset now = timeProvider.GetUtcNow();

        return await _executor.InTransactionAsync(
            async (connection, transaction, token) => {
                InsertQueuedEmailResult queuedEmail = await InsertQueuedEmailAsync(connection, transaction, request, emailId, now, token);
                if (queuedEmail.Inserted) {
                    await InsertOutboxMessageAsync(connection, transaction, outboxId, queuedEmail.Id, now, token);
                }

                MailRelayTelemetry.RecordQueueEvent(queuedEmail.Inserted ? "queued" : "duplicate");
                return queuedEmail.Id;
            },
            cancellationToken);
    }

    private static void ValidateRequest(RelayEmailMessageRequest request) {
        if (string.IsNullOrWhiteSpace(request.FromAddress)) {
            throw new ArgumentException("Email relay request must contain a sender address.", nameof(request));
        }

        if (string.IsNullOrWhiteSpace(request.Subject)) {
            throw new ArgumentException("Email relay request must contain a subject.", nameof(request));
        }

        if (string.IsNullOrWhiteSpace(request.HtmlBody)) {
            throw new ArgumentException("Email relay request must contain an HTML body.", nameof(request));
        }

        if (request.To.Count == 0) {
            throw new InvalidOperationException("Email relay request must contain at least one recipient.");
        }
    }

    private async Task<InsertQueuedEmailResult> InsertQueuedEmailAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        RelayEmailMessageRequest request,
        QueuedEmailId id,
        DateTimeOffset now,
        CancellationToken cancellationToken) {
        string? key = request.DeduplicationKey;
        bool inserted = await _executor.QueryInTransactionAsync(
            connection,
            transaction,
            InsertEmailSql,
            command => {
                command.Parameters.AddWithValue("id", id.Value);
                command.Parameters.AddWithValue("fromAddress", request.FromAddress);
                command.Parameters.AddWithValue("fromName", request.FromName);
                command.Parameters.AddWithValue("toRecipientsJson", JsonSerializer.Serialize(request.To, JsonOptions));
                command.Parameters.AddWithValue("subject", request.Subject);
                command.Parameters.AddWithValue("htmlBody", request.HtmlBody);
                command.Parameters.AddWithValue("textBody", (object?)request.TextBody ?? DBNull.Value);
                command.Parameters.AddWithValue("correlationId", (object?)request.CorrelationId ?? DBNull.Value);
                command.Parameters.AddWithValue("idempotencyKey", NpgsqlDbType.Text, (object?)key ?? DBNull.Value);
                command.Parameters.AddWithValue("purpose", request.Purpose);
                command.Parameters.AddWithValue("replyTo", (object?)request.ReplyTo ?? DBNull.Value);
                command.Parameters.AddWithValue("inReplyTo", (object?)request.InReplyTo ?? DBNull.Value);
                command.Parameters.AddWithValue("autoSubmitted", request.AutoSubmitted);
                command.Parameters.AddWithValue("maxAttempts", _queueOptions.MaxAttempts);
                command.Parameters.AddWithValue("availableAtUtc", now);
                command.Parameters.AddWithValue("createdAtUtc", now);
            },
            static (reader, token) => reader.ReadAsync(token),
            cancellationToken);
        if (inserted) {
            return new InsertQueuedEmailResult(id, Inserted: true);
        }

        // The insert can wait for a concurrent transaction. Use a fresh READ COMMITTED snapshot for its row.
        return await _executor.QueryInTransactionAsync(connection, transaction, ExistingEmailSql,
            command => command.Parameters.AddWithValue("idempotencyKey", NpgsqlDbType.Text,
                key ?? throw new InvalidOperationException("An unkeyed email must always be inserted.")),
            static async (reader, token) => {
                await RequireReturnedRowAsync(reader, token, "The original queued email could not be loaded.");
                return new InsertQueuedEmailResult(new QueuedEmailId(reader.GetGuid(0)), Inserted: false);
            }, cancellationToken);
    }

    private static async Task InsertOutboxMessageAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        MailRelayOutboxId outboxId,
        QueuedEmailId emailId,
        DateTimeOffset now,
        CancellationToken cancellationToken) {
        var command = new NpgsqlCommand(InsertOutboxSql, connection, transaction);
        await using (command) {
            command.Parameters.AddWithValue("id", outboxId.Value);
            command.Parameters.AddWithValue("emailId", emailId.Value);
            command.Parameters.AddWithValue("availableAtUtc", now);
            command.Parameters.AddWithValue("createdAtUtc", now);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    public Task<IReadOnlyList<QueuedEmailMessage>> ClaimDueBatchAsync(CancellationToken cancellationToken) =>
        ClaimDueAsync(id: null, Math.Min(_queueOptions.BatchSize, _queueOptions.MaxConcurrentDeliveries), cancellationToken);

    public async Task<QueuedEmailMessage?> TryClaimMessageByIdAsync(QueuedEmailId id, CancellationToken cancellationToken) =>
        (await ClaimDueAsync(id, 1, cancellationToken)).SingleOrDefault();

    private Task<IReadOnlyList<QueuedEmailMessage>> ClaimDueAsync(QueuedEmailId? id, int batchSize, CancellationToken cancellationToken) =>
        _executor.QueryAsync<IReadOnlyList<QueuedEmailMessage>>(
            ClaimDueSql,
            command => {
                command.Parameters.Add("id", NpgsqlDbType.Uuid).Value = (object?)id?.Value ?? DBNull.Value;
                command.Parameters.AddWithValue("batchSize", batchSize);
                command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
            },
            async (reader, token) => {
                var result = new List<QueuedEmailMessage>();
                while (await reader.ReadAsync(token)) {
                    result.Add(MailRelayQueueRowMapper.ReadQueuedEmailMessage(reader));
                }

                return result;
            },
            cancellationToken);

    public TimeSpan ClaimRenewalInterval => TimeSpan.FromSeconds(_queueOptions.LockTimeoutSeconds / 3d);

    public async Task<bool> RenewClaimAsync(QueuedEmailId id, int attemptCount, CancellationToken cancellationToken) {
        const string sql = """
                           update mailrelay_outbound_emails
                           set locked_at_utc = now()
                           where id = @id and status = 'processing' and attempt_count = @attemptCount
                             and locked_at_utc > now() - make_interval(secs => @lockTimeoutSeconds);
                           """;
        return await ExecuteClaimCommandAsync(sql, id, attemptCount, cancellationToken);
    }

    public async Task MarkSentAsync(QueuedEmailId id, int attemptCount, CancellationToken cancellationToken) {
        const string sql = $"""
                           update mailrelay_outbound_emails
                           set status = 'sent',
                               {MailRelayContentSql.Retire},
                               sent_at_utc = now(),
                               locked_at_utc = null,
                               last_error = null
                           where id = @id and status = 'processing' and attempt_count = @attemptCount
                             and locked_at_utc > now() - make_interval(secs => @lockTimeoutSeconds);
                           """;

        if (!await ExecuteClaimCommandAsync(sql, id, attemptCount, cancellationToken)) {
            throw new MailRelayClaimLostException();
        }
    }

    public async Task MarkSuppressedAsync(
        QueuedEmailId id,
        int attemptCount,
        IReadOnlyCollection<string> recipients,
        CancellationToken cancellationToken) {
        const string sql = $"""
                           update mailrelay_outbound_emails
                           set status = 'suppressed',
                               {MailRelayContentSql.Retire},
                               locked_at_utc = null,
                               last_error = @lastError
                           where id = @id and status = 'processing' and attempt_count = @attemptCount
                             and locked_at_utc > now() - make_interval(secs => @lockTimeoutSeconds);
                           """;

        NpgsqlConnection connection = await DataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command) {
                command.Parameters.AddWithValue("id", id.Value);
                command.Parameters.AddWithValue("attemptCount", attemptCount);
                command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
                command.Parameters.AddWithValue("lastError", Truncate($"Suppressed recipient(s): {string.Join(", ", recipients)}", 4000));
                if (await command.ExecuteNonQueryAsync(cancellationToken) != 1) {
                    throw new MailRelayClaimLostException();
                }
            }
        }
    }

    public async Task<MailRelayQueueStats> GetStatsAsync(CancellationToken cancellationToken) {
        const string sql = """
                           select
                               count(*) filter (where status = 'pending') as pending_count,
                               count(*) filter (where status = 'retry') as retry_count,
                               count(*) filter (where status = 'processing') as processing_count,
                               count(*) filter (where status = 'sent') as sent_count,
                               count(*) filter (where status = 'failed') as failed_count,
                               count(*) filter (where status = 'suppressed') as suppressed_count
                           from mailrelay_outbound_emails;
                           """;

        return await _executor.QueryAsync(
            sql,
            configure: null,
            async (reader, token) => await reader.ReadAsync(token)
                ? MailRelayQueueRowMapper.ReadQueueStats(reader)
                : new MailRelayQueueStats(0, 0, 0, 0, 0, 0),
            cancellationToken);
    }

    public async Task<MailRelayMessageDetails?> GetMessageDetailsAsync(QueuedEmailId id, CancellationToken cancellationToken) {
        const string sql = """
                           select
                               id,
                               status,
                               subject,
                               correlation_id,
                               attempt_count,
                               max_attempts,
                               created_at_utc,
                               available_at_utc,
                               locked_at_utc,
                               sent_at_utc,
                               last_error,
                               array(
                                   select suppression.email
                                   from mailrelay_suppressions suppression
                                   where (suppression.expires_at_utc is null or suppression.expires_at_utc > now())
                                     and suppression.email in (
                                         select lower(regexp_replace(address, '^\s+|\s+$', '', 'g'))
                                         from jsonb_array_elements_text(to_recipients_json) as recipient(address)
                                     )
                                   order by suppression.email
                               )
                           from mailrelay_outbound_emails
                           where id = @id;
                           """;

        return await _executor.QueryAsync(
            sql,
            command => command.Parameters.AddWithValue("id", id.Value),
            async (reader, token) => {
                if (!await reader.ReadAsync(token)) {
                    return null;
                }

                return await MailRelayQueueRowMapper.ReadMessageDetailsAsync(reader, token);
            },
            cancellationToken);
    }

    public async Task<DateTimeOffset?> MarkFailedAttemptAsync(QueuedEmailFailureDecision decision, CancellationToken cancellationToken) {
        DateTimeOffset? nextAvailableAt = decision.IsTerminalFailure
            ? (DateTimeOffset?)null
            : timeProvider.GetUtcNow().Add(ComputeBackoff(decision.AttemptCount));

        const string sql = $"""
                           update mailrelay_outbound_emails
                           set status = @status,
                               subject = case when @status = 'failed' then {MailRelayContentSql.JournalSubject} else subject end,
                               html_body = case when @status = 'failed' then '' else html_body end,
                               text_body = case when @status = 'failed' then {MailRelayContentSql.JournalText} else text_body end,
                               available_at_utc = coalesce(@availableAtUtc, available_at_utc),
                               locked_at_utc = null,
                               last_error = @lastError
                           where id = @id and status = 'processing' and attempt_count = @attemptCount
                             and locked_at_utc > now() - make_interval(secs => @lockTimeoutSeconds);
                           """;

        NpgsqlConnection connection = await DataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            NpgsqlTransaction transaction = await connection.BeginTransactionAsync(cancellationToken);
            await using (transaction) {
                var command = new NpgsqlCommand(sql, connection, transaction);
                await using (command) {
                    command.Parameters.AddWithValue("id", decision.Id.Value);
                    command.Parameters.AddWithValue("attemptCount", decision.AttemptCount);
                    command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
                    command.Parameters.AddWithValue("status", QueuedEmailStateCodec.ToStorage(decision.State));
                    command.Parameters.AddWithValue("availableAtUtc", (object?)nextAvailableAt ?? DBNull.Value);
                    command.Parameters.AddWithValue("lastError", Truncate(decision.Error, 4000));
                    if (await command.ExecuteNonQueryAsync(cancellationToken) != 1) {
                        throw new MailRelayClaimLostException();
                    }
                }

                if (nextAvailableAt is { } retryAt) {
                    await InsertOutboxMessageAsync(
                        connection,
                        transaction,
                        new MailRelayOutboxId(Guid.NewGuid()),
                        decision.Id,
                        retryAt,
                        cancellationToken);
                }

                await transaction.CommitAsync(cancellationToken);
            }

            return nextAvailableAt;
        }
    }

    private async Task<bool> ExecuteClaimCommandAsync(string sql, QueuedEmailId id, int attemptCount, CancellationToken cancellationToken) {
        NpgsqlConnection connection = await DataSource.OpenConnectionAsync(cancellationToken);
        bool updated;
        await using (connection) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command) {
                command.Parameters.AddWithValue("id", id.Value);
                command.Parameters.AddWithValue("attemptCount", attemptCount);
                command.Parameters.AddWithValue("lockTimeoutSeconds", _queueOptions.LockTimeoutSeconds);
                updated = await command.ExecuteNonQueryAsync(cancellationToken) == 1;
            }
        }
        return updated;
    }

}
