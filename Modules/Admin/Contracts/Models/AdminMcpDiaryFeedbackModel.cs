namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpDiaryFeedbackModel(
    Guid UserId,
    string? Email,
    string Language,
    bool IsContactable,
    bool AlreadyRequested,
    bool ExpiredTrialWithoutSubscription,
    DateTime? TrialEndsAtUtc,
    DateTime? LastActiveAtUtc,
    int DiaryEntryCount,
    int DiaryActiveDayCount,
    DateTime? LastDiaryEntryAtUtc);
