using FoodDiary.Modules.Admin.Application.Abstractions.Models;

namespace FoodDiary.Modules.Admin.Application.Services;

internal static class AdminDiaryFeedbackCandidateCriteria {
    internal static AdminDiaryFeedbackCriteria At(DateTime nowUtc) =>
        new(nowUtc, nowUtc.AddDays(-30), nowUtc.AddDays(-7), MinimumActiveDays: 2);
}
