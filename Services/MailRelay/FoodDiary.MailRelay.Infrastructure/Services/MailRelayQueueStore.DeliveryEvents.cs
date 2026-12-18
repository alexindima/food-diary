using Npgsql;
using NpgsqlTypes;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed partial class MailRelayQueueStore {
    public async Task<IReadOnlyList<MailRelayDeliveryEventEntry>> GetDeliveryEventsAsync(
        string? email, CancellationToken cancellationToken) =>
        (await GetDeliveryEventsPageAsync(email, 1, 100, cancellationToken)).Data;

    public async Task<MailRelayDeliveryEventEntry> RecordDeliveryEventAsync(
        IngestMailEventRequest request,
        string? suppressionReason,
        CancellationToken cancellationToken) {
        string normalizedEmail = MailRelayQueueRowMapper.NormalizeEmail(request.Email)
                              ?? throw new InvalidOperationException("Delivery event email must be provided.");
        DateTimeOffset occurredAtUtc = request.OccurredAtUtc ?? timeProvider.GetUtcNow();
        const string insert = """
                           insert into mailrelay_delivery_events (
                                   id,
                                   event_type,
                                   email,
                                   source,
                                   classification,
                                   provider_message_id,
                                   provider_event_id,
                                   reason,
                                   occurred_at_utc,
                                   created_at_utc
                           )
                           values (
                                   @id,
                                   @eventType,
                                   @email,
                                   @source,
                                   @classification,
                                   @providerMessageId,
                                   @providerEventId,
                                   @reason,
                                   @occurredAtUtc,
                                   now()
                           )
                           on conflict (source, provider_event_id, email, event_type) where provider_event_id is not null
                           do nothing
                           returning id, event_type, email, source, classification, provider_message_id,
                                     provider_event_id, reason, occurred_at_utc, created_at_utc;
                           """;

        const string existing = """
            select id, event_type, email, source, classification, provider_message_id,
                   provider_event_id, reason, occurred_at_utc, created_at_utc
            from mailrelay_delivery_events
            where source = @source and provider_event_id = @providerEventId
              and email = @email and event_type = @eventType;
            """;

        return await _executor.InTransactionAsync(async (connection, transaction, token) => {
            MailRelayDeliveryEventEntry? inserted = await _executor.QueryInTransactionAsync(
                connection, transaction, insert,
                command => {
                    BindEventKey(command);
                    command.Parameters.AddWithValue("id", Guid.NewGuid());
                    command.Parameters.AddWithValue("classification", (object?)request.Classification ?? DBNull.Value);
                    command.Parameters.AddWithValue("providerMessageId", (object?)request.ProviderMessageId ?? DBNull.Value);
                    command.Parameters.AddWithValue("reason", (object?)request.Reason ?? DBNull.Value);
                    command.Parameters.AddWithValue("occurredAtUtc", occurredAtUtc);
                },
                async (reader, ct) => await reader.ReadAsync(ct) ? await MailRelayQueueRowMapper.ReadDeliveryEventEntryAsync(reader, ct) : null,
                token);

            if (inserted is null) {
                // A concurrent insert may have committed while ON CONFLICT waited. Read its row in a fresh statement.
                return await _executor.QueryInTransactionAsync(connection, transaction, existing, BindEventKey,
                    async (reader, ct) => {
                        await RequireReturnedRowAsync(reader, ct, "Replayed delivery event could not be loaded.");
                        return await MailRelayQueueRowMapper.ReadDeliveryEventEntryAsync(reader, ct);
                    }, token);
            }

            if (suppressionReason is not null) {
                await UpsertSuppressionAsync(connection, transaction,
                    new CreateSuppressionRequest(inserted.Email, suppressionReason, inserted.Source), token);
            }
            return inserted;
        }, cancellationToken);

        void BindEventKey(NpgsqlCommand command) {
            command.Parameters.AddWithValue("eventType", request.EventType);
            command.Parameters.AddWithValue("email", normalizedEmail);
            command.Parameters.AddWithValue("source", request.Source);
            command.Parameters.AddWithValue("providerEventId", (object?)request.ProviderEventId ?? DBNull.Value);
        }
    }

    public async Task<MailRelayPage<MailRelayDeliveryEventEntry>> GetDeliveryEventsPageAsync(
        string? email, int page, int limit, CancellationToken cancellationToken) {
        int normalizedPage = Math.Clamp(page, 1, 10_000);
        int normalizedLimit = Math.Clamp(limit, 1, 100);
        int offset = (normalizedPage - 1) * normalizedLimit;
        const string sql = """
                           select count(*)
                           from mailrelay_delivery_events
                           where @email is null or email = @email;

                           select
                               id,
                               event_type,
                               email,
                               source,
                               classification,
                               provider_message_id,
                               provider_event_id,
                               reason,
                               occurred_at_utc,
                               created_at_utc
                           from mailrelay_delivery_events
                           where @email is null or email = @email
                           order by created_at_utc desc, id desc
                           limit @limit offset @offset;
                           """;

        return await _executor.QueryPageAsync(
            sql,
            command => {
                command.Parameters.Add("email", NpgsqlDbType.Text).Value = (object?)MailRelayQueueRowMapper.NormalizeEmail(email) ?? DBNull.Value;
                command.Parameters.AddWithValue("limit", normalizedLimit);
                command.Parameters.AddWithValue("offset", offset);
            },
            async (reader, token) => {
                await RequireReturnedRowAsync(reader, token, "Delivery event count query did not return a row.");
                int total = checked((int)reader.GetInt64(0));
                await reader.NextResultAsync(token);
                var result = new List<MailRelayDeliveryEventEntry>();
                while (await reader.ReadAsync(token)) {
                    result.Add(await MailRelayQueueRowMapper.ReadDeliveryEventEntryAsync(reader, token));
                }

                int totalPages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)normalizedLimit);
                return new MailRelayPage<MailRelayDeliveryEventEntry>(result, normalizedPage, normalizedLimit, totalPages, total);
            },
            cancellationToken);
    }

}
