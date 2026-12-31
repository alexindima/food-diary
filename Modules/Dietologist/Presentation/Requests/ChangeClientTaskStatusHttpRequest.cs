namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record ChangeClientTaskStatusHttpRequest(
    string Status,
    Guid? MealId = null,
    DateTime? ExpectedStatusChangedAtUtc = null);
