using FoodDiary.Modules.Dietologist.Application.EventHandlers;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations;

public sealed class BulkCreateRecommendationsCommandHandler(
    IRecommendationWriteRepository recommendationRepository,
    IRecommendationBulkDispatchLookupRepository dispatchLookupRepository,
    IRecommendationBulkDispatchWriteRepository dispatchWriteRepository,
    IDietologistInvitationReadModelRepository invitationRepository,
    IDietologistInvitationCreationRepository invitationLocks,
    ICurrentUserAccessService userContextService,
    RecommendationAuthorLabels authors)
    : ICommandHandler<BulkCreateRecommendationsCommand, Result<BulkRecommendationResultModel>> {
    public async Task<Result<BulkRecommendationResultModel>> Handle(
        BulkCreateRecommendationsCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, userContextService, cancellationToken);
        if (dietologistIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<BulkRecommendationResultModel>(dietologistIdResult);
        }

        UserId dietologistId = dietologistIdResult.Value;
        UserId[] clientIds = [.. command.ClientUserIds.Select(id => new UserId(id))];
        string idempotencyKey = command.IdempotencyKey.Trim();
        if (await dispatchLookupRepository.LockAndCheckContentConflictAsync(
            dietologistId, idempotencyKey, command.Text.Trim(), cancellationToken)) {
            return Result.Failure<BulkRecommendationResultModel>(DietologistErrors.BulkContentConflict);
        }
        IReadOnlyList<RecommendationBulkDispatchReadModel> existing = await dispatchLookupRepository.GetExistingAsync(
            dietologistId,
            idempotencyKey,
            clientIds,
            cancellationToken);
        var existingByClient = existing.ToDictionary(
            dispatch => dispatch.ClientUserId,
            dispatch => dispatch.RecommendationId);

        UserId[] pending = [.. clientIds.Where(id => !existingByClient.ContainsKey(id.Value))];
        IReadOnlyDictionary<UserId, RecommendationRecipientReadModel> recipients = new Dictionary<UserId, RecommendationRecipientReadModel>();
        if (pending.Length > 0) {
            await invitationLocks.LockClientsAsync(pending, cancellationToken);
            recipients = await invitationRepository.GetActiveRecipientsAsync(dietologistId, pending, cancellationToken);
        }
        List<RecommendationId> created = [];
        List<BulkRecommendationRecipientResultModel> results = [with(capacity: clientIds.Length)];
        for (int index = 0; index < clientIds.Length; index++) {
            BulkRecommendationRecipientResultModel result = await ProcessClientAsync(
                dietologistId,
                clientIds[index],
                command.ExpectedInvitationIds?[index],
                command.Text,
                idempotencyKey,
                existingByClient,
                recipients,
                cancellationToken);
            results.Add(result);
            if (result is BulkRecommendationRecipientResultModel.Created added) {
                created.Add(new RecommendationId(added.Id));
            }
        }

        authors.RegisterBatch(dietologistId, created);
        return Result.Success(new BulkRecommendationResultModel(idempotencyKey, results));
    }

    private async Task<BulkRecommendationRecipientResultModel> ProcessClientAsync(
        UserId dietologistId,
        UserId clientId,
        Guid? expectedInvitationId,
        string text,
        string idempotencyKey,
        IReadOnlyDictionary<Guid, Guid> existingByClient,
        IReadOnlyDictionary<UserId, RecommendationRecipientReadModel> recipients,
        CancellationToken cancellationToken) {
        if (existingByClient.TryGetValue(clientId.Value, out Guid recommendationId)) {
            return new BulkRecommendationRecipientResultModel.AlreadyProcessed(clientId.Value, recommendationId);
        }

        if (!recipients.TryGetValue(clientId, out RecommendationRecipientReadModel? access) ||
            (expectedInvitationId is { } expected && access.InvitationId.Value != expected)) {
            return new BulkRecommendationRecipientResultModel.Rejected(clientId.Value, DietologistErrors.AccessDenied.Code);
        }

        Error? permissionError = DietologistAccessPolicy.EnsureRecommendationPermission(access.Permissions.ToApplicationModel());
        if (permissionError is not null) {
            return new BulkRecommendationRecipientResultModel.Rejected(clientId.Value, permissionError.Code);
        }

        var recommendation = Recommendation.Create(dietologistId, clientId, text, access.InvitationId);
        await recommendationRepository.AddAsync(recommendation, cancellationToken);
        await dispatchWriteRepository.AddAsync(
            RecommendationBulkDispatch.Create(dietologistId, clientId, recommendation.Id, idempotencyKey),
            cancellationToken);
        return new BulkRecommendationRecipientResultModel.Created(clientId.Value, recommendation.Id.Value);
    }
}
