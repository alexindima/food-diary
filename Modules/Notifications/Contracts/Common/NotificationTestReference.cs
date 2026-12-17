namespace FoodDiary.Modules.Notifications.Contracts.Common;

public static class NotificationTestReference {
    public static string Create(string type) => $"{Prefix(type)}{Guid.NewGuid():N}";

    public static bool Matches(string type, string? referenceId) {
        string prefix = Prefix(type);
        return referenceId?.Length == prefix.Length + 32 &&
            referenceId.StartsWith(prefix, StringComparison.Ordinal) &&
            Guid.TryParseExact(referenceId.AsSpan(prefix.Length), "N", out Guid id) && id != Guid.Empty;
    }

    private static string Prefix(string type) => $"test-notification:{type}:";
}
