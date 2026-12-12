namespace FoodDiary.JobManager.Services;

public sealed class BillingRenewalOptions {
    public const string SectionName = "BillingRenewal";

    private const string RecurringProvider = "YooKassa";

    public bool Enabled { get; init; }
    public string Provider { get; init; } = RecurringProvider;
    public int BatchSize { get; init; } = 50;
    public string Cron { get; init; } = "15 * * * *";

    public static bool HasValidConfiguration(BillingRenewalOptions options) =>
        !options.Enabled ||
        (string.Equals(options.Provider?.Trim(), RecurringProvider, StringComparison.OrdinalIgnoreCase) &&
            options.BatchSize > 0 &&
            !string.IsNullOrWhiteSpace(options.Cron));
}
