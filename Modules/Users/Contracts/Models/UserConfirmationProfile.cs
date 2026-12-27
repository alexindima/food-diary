namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserConfirmationProfile(
    bool HasPassword,
    string? ConfirmedEmail,
    long? TelegramUserId,
    string? Language,
    long SecurityVersion);
