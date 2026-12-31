namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record CreateClientTaskHttpRequest(
    string Title,
    string? Details,
    DateTime? DueAtUtc,
    Guid? RecommendationId = null,
    DateOnly? DueDate = null,
    string? MealType = null,
    bool RequiresPhoto = false);
