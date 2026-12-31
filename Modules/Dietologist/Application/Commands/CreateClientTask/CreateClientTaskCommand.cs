using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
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

    internal bool HasValidMealRequirement() => MealType is null
        ? !RequiresPhoto
        : DueDate.HasValue && DueAtUtc is null &&
            Enum.GetNames<MealType>().Contains(MealType, StringComparer.OrdinalIgnoreCase);
}
