using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Text.Json;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

public static class MealPlanScheduleRevision {
    public const string None = "none";

    public static bool IsValidOrNone([NotNullWhen(true)] string? revision) =>
        string.Equals(revision, None, StringComparison.Ordinal) || IsValid(revision);

    public static bool IsValid(string? revision) =>
        revision is { Length: 64 } && revision.All(static c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    public static string? Compute(Guid planId, DateOnly? startDate, DateTime? modifiedOnUtc) {
        if (startDate is null) {
            return null;
        }

        // Match PostgreSQL timestamp precision even when returning a newly started plan before SaveChanges.
        long? modifiedMicroseconds = modifiedOnUtc?.Ticks / TimeSpan.TicksPerMicrosecond;
        var schedule = new { planId, startDate, modifiedMicroseconds };
        return Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(schedule)));
    }
}
