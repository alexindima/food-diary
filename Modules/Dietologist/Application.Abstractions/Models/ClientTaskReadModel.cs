using FoodDiary.Modules.Dietologist.Domain.Enums;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record ClientTaskReadModel(
    Guid Id,
    Guid DietologistUserId,
    Guid ClientUserId,
    string Title,
    string? Details,
    DateTime? DueAtUtc,
    ClientTaskStatus Status,
    DateTime CreatedAtUtc,
    DateTime? StatusChangedAtUtc,
    Guid? RecommendationId = null,
    bool CanChangeStatus = false,
    string? DietologistFirstName = null,
    string? DietologistLastName = null,
    string? MealType = null,
    bool RequiresPhoto = false,
    DateOnly? MealDate = null,
    Guid? LinkedMealId = null,
    bool CanViewMeals = false,
    DateOnly? LinkedMealDate = null,
    DateOnly? DueDate = null,
    DateOnly? CreatedDate = null,
    DateOnly? StatusChangedDate = null);
