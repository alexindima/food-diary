using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetClientTasksForDietologist;

public sealed class GetClientTasksForDietologistQueryHandler(
    IClientTaskReadModelRepository taskRepository,
    IDietologistInvitationReadModelRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider timeProvider)
    : IQueryHandler<GetClientTasksForDietologistQuery, Result<IReadOnlyList<ClientTaskModel>>> {
    public async Task<Result<IReadOnlyList<ClientTaskModel>>> Handle(
        GetClientTasksForDietologistQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, currentUserAccessService, cancellationToken: cancellationToken);
        if (dietologistIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<ClientTaskModel>>(dietologistIdResult);
        }

        Result<UserId> clientIdResult = DietologistRequiredIdParser.Parse(
            query.ClientUserId,
            nameof(query.ClientUserId),
            "Client user id must not be empty.",
            value => new UserId(value));
        if (clientIdResult.IsFailure) {
            return Result.Failure<IReadOnlyList<ClientTaskModel>>(clientIdResult.Error);
        }

        Result accessResult = await DietologistAccessPolicy.EnsureCanAccessClientReadModelAsync(
            invitationRepository,
            dietologistIdResult.Value,
            clientIdResult.Value,
            cancellationToken);
        if (accessResult.IsFailure) {
            return Result.Failure<IReadOnlyList<ClientTaskModel>>(accessResult.Error);
        }

        int page = PaginationPolicy.NormalizePage(query.Page);
        int limit = PaginationPolicy.NormalizePageSize(query.Limit);
        IReadOnlyList<ClientTaskReadModel> tasks = query.RecommendationId.HasValue || query.TaskId.HasValue
            ? await taskRepository.GetFilteredForDietologistAsync(
                dietologistIdResult.Value, clientIdResult.Value,
                new ClientTaskFilter(TaskId: query.TaskId, RecommendationId: query.RecommendationId), page, limit, cancellationToken)
            : await taskRepository.GetByDietologistAndClientAsync(
                dietologistIdResult.Value, clientIdResult.Value, page, limit, cancellationToken);
        DateTime utcNow = timeProvider.GetUtcNow().UtcDateTime;
        return Result.Success<IReadOnlyList<ClientTaskModel>>(
            tasks.Select(task => task.ToModel(utcNow, forDietologist: true)).ToList());
    }
}
