using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;

namespace FoodDiary.Modules.Dietologist.Application.Models;

public sealed record ClientProfileModel(
    ClientSummaryModel Client,
    string? TimeZoneId,
    DateOnly CalendarToday,
    IReadOnlyList<AttentionSignalModel> Signals,
    int OpenTaskCount,
    int CompletedTaskCount,
    IReadOnlyList<ClientTaskModel> TaskPreview,
    RecommendationModel? LatestReply);
