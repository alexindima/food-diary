using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.PersistenceModel.Persistence.Configurations.Users;

// Maintained by PostgreSQL alongside role, preference and account writes, including raw billing SQL.
public sealed class WeeklyAnalysisWindow {
    public long Id { get; private init; }
    public UserId UserId { get; private init; }
    public Guid ConsentId { get; private init; }
    public DateTime FromUtc { get; private init; }
    public DateTime? UntilUtc { get; private init; }
    public string? TimeZoneId { get; private init; }
    public DateTime? TrialStartUtc { get; private init; }
    public bool HasPremiumRole { get; private init; }
    public DateTime? PremiumEndsAtUtc { get; private init; }
    public DateTime? ManualEndsAtUtc { get; private init; }
}
