using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

/// <summary>Serializes a report decision with consent, account and subscription changes in the caller transaction.</summary>
public interface IUserAnalysisAccess : IWriteCapability {
    Task<IReadOnlyList<AnalysisCandidate>> ReadCandidatesAsync(long afterId, DateTime? closeAnchorUtc,
        DateTime sinceUtc, DateTime nowUtc, CancellationToken cancellationToken);
    Task<UserAnalysisAccess?> LockAsync(UserId userId, CancellationToken cancellationToken);
    Task<IReadOnlyList<AnalysisCoverage>> ReadCoverageAsync(UserId userId, Guid consentId,
        DateTime fromUtc, DateTime untilUtc, CancellationToken cancellationToken);
}
