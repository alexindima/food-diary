namespace FoodDiary.Modules.Dietologist.Presentation.Responses;

public sealed record ClientTaskHttpResponse(
    Guid Id,
    Guid DietologistUserId,
    Guid ClientUserId,
    string Title,
    string? Details,
    DateTime? DueAtUtc,
    string Status,
    bool IsOverdue,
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
    DateOnly? LinkedMealDate = null);
