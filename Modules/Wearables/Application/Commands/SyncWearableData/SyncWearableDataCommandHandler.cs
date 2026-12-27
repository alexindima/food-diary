using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Common;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;

namespace FoodDiary.Modules.Wearables.Application.Commands.SyncWearableData;

public sealed class SyncWearableDataCommandHandler(
    IEnumerable<IWearableClient> wearableClients,
    IWearableConnectionWriteRepository connectionRepository,
    IWearableSyncWriteRepository syncRepository,
    IWearableTransactionRunner transactionRunner,
    ICurrentUserAccessService currentUserAccessService,
    IWearableTokenProtector tokenProtector,
    IUnitOfWork unitOfWork,
    IUserPrivacyStateReader privacy)
    : ICommandHandler<SyncWearableDataCommand, Result<WearableDailySummaryModel>> {
    public async Task<Result<WearableDailySummaryModel>> Handle(
        SyncWearableDataCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<WearableDailySummaryModel>(userIdResult);
        }
        if ((await privacy.GetAsync(userIdResult.Value, cancellationToken))?.HealthAcceptedAtUtc is null) {
            return Result.Failure<WearableDailySummaryModel>(new Error("Privacy.HealthConsentRequired", "Health data processing consent is required for wearable import.", ErrorKind.Forbidden));
        }

        Result<WearableProvider> providerResult = WearableProviderParser.Parse(command.Provider);
        if (providerResult.IsFailure) {
            return Result.Failure<WearableDailySummaryModel>(providerResult.Error);
        }

        WearableProvider provider = providerResult.Value;

        IWearableClient? client = wearableClients.FirstOrDefault(c => c.Provider == provider);
        if (client is null) {
            return Result.Failure<WearableDailySummaryModel>(WearableErrors.ProviderNotConfigured(command.Provider));
        }

        string serializationKey = WearableConnectionLock.Key(userIdResult.Value, provider);
        Result<bool> syncResult = await transactionRunner.ExecuteSerializedAsync(
            serializationKey,
            token => SynchronizeAsync(command, userIdResult.Value, provider, client, token),
            cancellationToken);
        if (syncResult.IsFailure) {
            return Result.Failure<WearableDailySummaryModel>(syncResult.Error);
        }

        WearableDailySummaryModel summary = await BuildSummaryAsync(userIdResult.Value, command.Date, cancellationToken);
        return Result.Success(summary);
    }

    private async Task<Result<bool>> SynchronizeAsync(
        SyncWearableDataCommand command,
        UserId userId,
        WearableProvider provider,
        IWearableClient client,
        CancellationToken cancellationToken) {
        WearableConnection? connection = await connectionRepository.GetAsync(userId, provider, cancellationToken);
        if (connection?.IsActive != true) {
            return Result.Failure<bool>(WearableErrors.NotConnected(command.Provider));
        }

        // Refresh token if expired
        if (connection.IsTokenExpired() && connection.RefreshToken is not null) {
            string refreshToken = tokenProtector.Unprotect(connection.RefreshToken.Value);
            Result<WearableTokenResult> refreshed = await client.RefreshTokenAsync(refreshToken, cancellationToken);
            if (refreshed.IsFailure) {
                if (string.Equals(refreshed.Error.Code, WearableErrors.AuthFailed(command.Provider).Code, StringComparison.Ordinal)) {
                    connection.Deactivate();
                    await PersistConnectionAsync(connection, cancellationToken);
                }
                return Result.Failure<bool>(refreshed.Error);
            }
            WearableTokenResult refreshResult = refreshed.Value;
            // A rotation cannot switch accounts. Only an explicit reconnect can advance the source revision.
            if (!string.IsNullOrWhiteSpace(refreshResult.ExternalUserId) &&
                !string.Equals(connection.ExternalUserId, refreshResult.ExternalUserId.Trim(), StringComparison.Ordinal)) {
                return Result.Failure<bool>(WearableErrors.SyncFailed(command.Provider));
            }

            ProtectedWearableToken protectedAccessToken = tokenProtector.Protect(refreshResult.AccessToken);
            ProtectedWearableToken? protectedRefreshToken = refreshResult.RefreshToken is null ? null : tokenProtector.Protect(refreshResult.RefreshToken);
            connection.UpdateTokens(protectedAccessToken, protectedRefreshToken, refreshResult.ExpiresAtUtc);
            // Rotation can invalidate the old token immediately. Finish this checkpoint
            // under the session lock before observing cancellation of the optional import.
            using var checkpoint = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await PersistConnectionAsync(connection, checkpoint.Token);
            cancellationToken.ThrowIfCancellationRequested();
        }

        string accessToken = tokenProtector.Unprotect(connection.AccessToken);
        Result<IReadOnlyList<WearableDataPoint>> dataResult = await client
            .FetchDailyDataAsync(accessToken, command.Date, cancellationToken);
        if (dataResult.IsFailure) {
            return Result.Failure<bool>(dataResult.Error);
        }

        ProtectLegacyTokens(connection, accessToken);

        await StoreDataPointsAsync(connection, command.Date, dataResult.Value, cancellationToken);

        connection.MarkSynced();
        await connectionRepository.UpdateAsync(connection, cancellationToken);

        return Result.Success(value: true);
    }

    private async Task PersistConnectionAsync(
        WearableConnection connection,
        CancellationToken cancellationToken) {
        await connectionRepository.UpdateAsync(connection, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private void ProtectLegacyTokens(WearableConnection connection, string accessToken) {
        if (connection.AccessToken.IsProtected &&
            connection.RefreshToken?.IsProtected != false) {
            return;
        }

        connection.UpdateTokens(
            tokenProtector.Protect(accessToken),
            connection.RefreshToken is null ? null : tokenProtector.Protect(tokenProtector.Unprotect(connection.RefreshToken.Value)),
            connection.TokenExpiresAtUtc);
    }

    private async Task StoreDataPointsAsync(
        WearableConnection connection,
        DateTime date,
        IReadOnlyList<WearableDataPoint> dataPoints,
        CancellationToken cancellationToken) {
        foreach (WearableDataPoint point in dataPoints) {
            WearableSyncEntry? existing = await syncRepository
                .GetAsync(connection.UserId, connection.Provider, point.DataType, date, cancellationToken);
            if (existing is not null) {
                existing.UpdateReading(point.ToReading());
                await syncRepository.UpdateAsync(existing, cancellationToken);
                continue;
            }

            var entry = WearableSyncEntry.CreateWithReading(connection, WearableSyncDay.FromDate(date), point.ToReading());
            await syncRepository.AddAsync(entry, cancellationToken);
        }
    }

    private async Task<WearableDailySummaryModel> BuildSummaryAsync(
        UserId userId,
        DateTime date,
        CancellationToken cancellationToken) {
        IReadOnlyList<WearableSyncEntry> entries = await syncRepository.GetDailySummaryAsync(userId, date, cancellationToken);
        return WearableSummaryCalculator.Calculate(date, entries.Select(entry => (entry.DataType, entry.Value)));
    }

}
