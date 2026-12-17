using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Audit.Contracts.Common.Abstractions.Audit;

/// <summary>Schedules best-effort structured diagnostics after the outer command commits.
/// Use a transactional journal for mandatory audit history.</summary>
public interface IAuditLogger {
    void Log(string action, UserId actorId, string? targetType = null, string? targetId = null, string? details = null);
}
