using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Audit.Infrastructure.Persistence;

// Capture immutable values at the call site. The command pipeline discards failed attempts.
internal sealed class PostCommitAuditLogger(IPostCommitActionQueue actions, StructuredAuditLogger writer) : IAuditLogger {
    public void Log(string action, UserId actorId, string? targetType = null, string? targetId = null, string? details = null) =>
        actions.Enqueue(action, token => {
            token.ThrowIfCancellationRequested();
            writer.Log(action, actorId, targetType, targetId, details);
            return Task.CompletedTask;
        });
}
