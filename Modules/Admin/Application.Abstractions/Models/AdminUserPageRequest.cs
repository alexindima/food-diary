using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminUserPageRequest(
    string? Search,
    int Page,
    int Limit,
    UserAccountStatusFilter Status,
    UserAdministrationFilter Filter,
    DateTime NowUtc,
    AdminDiaryFeedbackCriteria? Feedback,
    bool ExpiredTrialWithoutSubscriptionOnly);
