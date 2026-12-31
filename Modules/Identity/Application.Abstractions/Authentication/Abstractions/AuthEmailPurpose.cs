namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public enum AuthEmailPurpose {
    PasswordReset = 0,
    EmailVerification = 1,
    TelegramBackup = 2,
    EmailLoginCode = 3,
}
