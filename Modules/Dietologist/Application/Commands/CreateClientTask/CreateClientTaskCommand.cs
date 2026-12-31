using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;

public sealed record CreateClientTaskCommand(
    Guid? UserId,
    Guid ClientUserId,
    string Title,
    string? Details,
    DateTime? DueAtUtc,
    Guid? RecommendationId = null,
    DateOnly? DueDate = null,
    string? MealType = null,
    bool RequiresPhoto = false) : ICommand<Result<ClientTaskModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }

    internal bool TryGetMealRequirement(out MealType? meal) {
        meal = null;
        if (MealType is null) {
            return !RequiresPhoto;
        }

        if (!DueDate.HasValue || DueAtUtc.HasValue ||
            !DietologistEnumValueParser.TryParse(MealType, out MealType parsed) ||
            !string.Equals(Enum.GetName(parsed), MealType, StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        meal = parsed;
        return true;
    }
}
