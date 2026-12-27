using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

public sealed record AnalysisAuthorization(UserId UserId, Guid ConsentId, string NoticeVersion, string Language, AnalysisBasis Basis);
