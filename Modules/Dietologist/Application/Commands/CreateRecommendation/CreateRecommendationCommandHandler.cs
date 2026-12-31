using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;

public sealed class CreateRecommendationCommandHandler(
    IDietologistInvitationReadModelRepository invitationRepository,
    IDietologistInvitationCreationRepository invitationLocks,
    IRecommendationWriteRepository recommendationRepository,
    IDietologistUserContextService dietologistUserContextService,
    IRecommendationReadModelRepository readModels)
    : ICommandHandler<CreateRecommendationCommand, Result<RecommendationModel>> {
    public async Task<Result<RecommendationModel>> Handle(
        CreateRecommendationCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            dietologistUserContextService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<RecommendationModel>(userIdResult);
        }

        UserId dietologistUserId = userIdResult.Value;
        Result<UserDietologistProfileModel> dietologistResult = await dietologistUserContextService.GetAccessibleProfileAsync(dietologistUserId, cancellationToken);
        if (dietologistResult.IsFailure) {
            return Result.Failure<RecommendationModel>(dietologistResult.Error);
        }

        Result<UserId> clientUserIdResult = UserIdParser.Parse(
            command.ClientUserId,
            Errors.Validation.Invalid(nameof(command.ClientUserId), "Client user ID is required"));
        if (clientUserIdResult.IsFailure) {
            return UserIdParser.ToFailure<RecommendationModel>(clientUserIdResult);
        }

        UserId clientUserId = clientUserIdResult.Value;

        Result<DietologistInvitationId> accessResult = await DietologistAccessPolicy.LockRecommendationRelationshipAsync(
            invitationLocks, invitationRepository, dietologistUserId, clientUserId, existing: null, cancellationToken,
            requireMeals: command.MealId.HasValue);

        if (accessResult.IsFailure) {
            return Result.Failure<RecommendationModel>(accessResult.Error);
        }

        DateOnly? mealDate = null;
        if (command.MealId is Guid mealId) {
            mealDate = await readModels.GetMealDateAsync(clientUserId, mealId, cancellationToken);
            if (!mealDate.HasValue) {
                return Result.Failure<RecommendationModel>(Errors.Validation.Invalid(
                    nameof(command.MealId), "Choose an existing meal from this client's diary."));
            }
        }

        var recommendation = Recommendation.Create(dietologistUserId, clientUserId, command.Text, accessResult.Value,
            command.MealId is Guid linkedId ? new MealId(linkedId) : null);
        await recommendationRepository.AddAsync(recommendation, cancellationToken);

        return Result.Success(recommendation.ToModel(mealDate));
    }
}
