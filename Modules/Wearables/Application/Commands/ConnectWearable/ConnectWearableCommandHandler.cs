using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Common;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;

namespace FoodDiary.Modules.Wearables.Application.Commands.ConnectWearable;

public sealed class ConnectWearableCommandHandler(
    IEnumerable<IWearableClient> wearableClients,
    IWearableConnectionWriteRepository connectionRepository,
    IWearableTransactionRunner transactionRunner,
    IWearableOAuthStateService stateService,
    ICurrentUserAccessService currentUserAccessService,
    IWearableTokenProtector tokenProtector)
    : ICommandHandler<ConnectWearableCommand, Result<WearableConnectionModel>> {
    public async Task<Result<WearableConnectionModel>> Handle(
        ConnectWearableCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<WearableConnectionModel>(userIdResult);
        }

        Result<WearableProvider> providerResult = WearableProviderParser.Parse(command.Provider);
        if (providerResult.IsFailure) {
            return Result.Failure<WearableConnectionModel>(providerResult.Error);
        }

        WearableProvider provider = providerResult.Value;

        string serializationKey = WearableConnectionLock.Key(userIdResult.Value, provider);
        return await transactionRunner.ExecuteSerializedAsync(
            serializationKey,
            token => ConnectAsync(command, userIdResult.Value, provider, token),
            cancellationToken);
    }

    private async Task<Result<WearableConnectionModel>> ConnectAsync(
        ConnectWearableCommand command,
        UserId userId,
        WearableProvider provider,
        CancellationToken cancellationToken) {
        WearableConnection? existing = await connectionRepository
            .GetAsync(userId, provider, cancellationToken);
        if (existing is not null && string.Equals(existing.LastConnectRequestId, command.RequestId, StringComparison.Ordinal)) {
            return string.Equals(existing.LastConnectRequestHash, command.RequestHash, StringComparison.Ordinal)
                ? Result.Success(ToModel(existing))
                : Result.Failure<WearableConnectionModel>(WearableErrors.IdempotencyConflict);
        }

        IWearableClient? client = wearableClients.FirstOrDefault(c => c.Provider == provider);
        if (client is null) {
            return Result.Failure<WearableConnectionModel>(WearableErrors.ProviderNotConfigured(command.Provider));
        }

        if (!stateService.IsValidState(command.State, userId, provider)) {
            return Result.Failure<WearableConnectionModel>(WearableErrors.InvalidState);
        }

        WearableTokenResult? tokenResult = await client.ExchangeCodeAsync(command.Code, cancellationToken);
        if (tokenResult is null) {
            return Result.Failure<WearableConnectionModel>(WearableErrors.AuthFailed(command.Provider));
        }

        // The authorization code has already been consumed. Stage the replay identity and
        // credentials together. The session coordinator also bounds the final commit.
        using var checkpoint = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        ProtectedWearableToken protectedAccessToken = tokenProtector.Protect(tokenResult.AccessToken);
        ProtectedWearableToken? protectedRefreshToken = tokenResult.RefreshToken is null ? null : tokenProtector.Protect(tokenResult.RefreshToken);
        if (existing is not null) {
            existing.Reconnect(
                tokenResult.ExternalUserId,
                protectedAccessToken,
                protectedRefreshToken,
                tokenResult.ExpiresAtUtc);
            existing.RecordConnectRequest(command.RequestId, command.RequestHash);
            await connectionRepository.UpdateAsync(existing, checkpoint.Token);
            return Result.Success(ToModel(existing));
        }

        var connection = WearableConnection.Create(
            userId,
            provider,
            tokenResult.ExternalUserId,
            protectedAccessToken,
            protectedRefreshToken,
            tokenResult.ExpiresAtUtc);
        connection.RecordConnectRequest(command.RequestId, command.RequestHash);

        await connectionRepository.AddAsync(connection, checkpoint.Token);
        return Result.Success(ToModel(connection));
    }

    private static WearableConnectionModel ToModel(WearableConnection c) =>
        new(c.Provider.ToString(),
            c.ExternalUserId,
            c.IsActive,
            c.LastSyncedAtUtc,
            c.CreatedOnUtc,
            WearableConnectionModel.ComputeRevision(c.Id, c.SourceRevision, c.LastConnectRequestId));
}
