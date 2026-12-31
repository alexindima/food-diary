using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

namespace FoodDiary.Modules.Identity.Infrastructure.Authentication;

internal static class AuthEmailSendPolicy {
    public const int MaximumSends = 5;
    public const int MinimumIntervalMilliseconds = 60_000;
    public const int WindowMilliseconds = 3_600_000;

    public static string Key(string email, AuthEmailPurpose purpose) {
        string normalized = email.Trim().ToLowerInvariant();
        string hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalized)));
        return $"fooddiary:auth-email:{purpose}:{hash}";
    }
}
