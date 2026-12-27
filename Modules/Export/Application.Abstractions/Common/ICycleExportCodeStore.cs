using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Export.Application.Abstractions.Common;

public interface ICycleExportCodeStore : IWriteCapability {
    public const int LifetimeSeconds = 300;
    public const int ResendAfterSeconds = 60;
    public const int MaxAttempts = 5;
    public const int MaxSendsPerHour = 5;

    Task<bool> TryIssueAsync(Guid userId, Guid challengeId, string binding, string code, CancellationToken cancellationToken);
    Task<bool> TryConsumeAsync(Guid userId, Guid challengeId, string binding, string code, CancellationToken cancellationToken);
    Task RevokeAsync(Guid userId, Guid challengeId, CancellationToken cancellationToken);
}
