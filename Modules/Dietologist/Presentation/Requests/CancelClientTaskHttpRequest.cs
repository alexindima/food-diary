namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record CancelClientTaskHttpRequest(DateTime? ExpectedStatusChangedAtUtc);
