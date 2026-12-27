namespace FoodDiary.Modules.Export.Application.Models;

public sealed record CycleExportCodeModel(Guid ChallengeId, int ExpiresInSeconds, int ResendAfterSeconds);
