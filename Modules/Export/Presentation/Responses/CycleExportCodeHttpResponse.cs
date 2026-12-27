namespace FoodDiary.Modules.Export.Presentation.Responses;

public sealed record CycleExportCodeHttpResponse(Guid ChallengeId, int ExpiresInSeconds, int ResendAfterSeconds);
