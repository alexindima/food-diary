using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminDiaryFeedbackAccount(
    UserId UserId,
    string? Email,
    string? Language,
    bool IsContactable,
    DateTime? TrialEndsAtUtc,
    DateTime? LastActiveAtUtc,
    AdminUserDiaryActivity DiaryActivity,
    bool AlreadyRequested,
    bool ExpiredTrialWithoutSubscription);
