using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Common;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Wearables.Domain.Entities;

namespace FoodDiary.Modules.Wearables.Application.Commands.DisconnectWearable;

public sealed class DisconnectWearableCommandHandler(
    IWearableConnectionWriteRepository connectionRepository,
    ICurrentUserAccessService currentUserAccessService,
    IWearableTransactionRunner transactionRunner)
    : ICommandHandler<DisconnectWearableCommand, Result> {
    public async Task<Result> Handle(
        DisconnectWearableCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        Result<WearableProvider> providerResult = WearableProviderParser.Parse(command.Provider);
        if (providerResult.IsFailure) {
            return Result.Failure(providerResult.Error);
        }

        WearableProvider provider = providerResult.Value;

        return await transactionRunner.ExecuteSerializedAsync(
            WearableConnectionLock.Key(userIdResult.Value, provider),
            token => DisconnectAsync(userIdResult.Value, provider, command.ExpectedRevision, token),
            cancellationToken);
    }

    private async Task<Result> DisconnectAsync(UserId userId, WearableProvider provider, string expectedRevision, CancellationToken cancellationToken) {
        WearableConnection? connection = await connectionRepository.GetAsync(userId, provider, cancellationToken);
        if (connection is null) {
            return Result.Failure(WearableErrors.NotConnected(provider.ToString()));
        }

        string revision = WearableConnectionModel.ComputeRevision(connection.Id, connection.SourceRevision, connection.LastConnectRequestId);
        if (!string.Equals(expectedRevision, revision, StringComparison.Ordinal)) {
            return Result.Failure(WearableErrors.ConnectionChanged);
        }

        connection.Deactivate();
        await connectionRepository.UpdateAsync(connection, cancellationToken);
        return Result.Success();
    }
}
