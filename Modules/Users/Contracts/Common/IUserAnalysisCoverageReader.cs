using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

/// <summary>Historical access under the owner's current analysis consent, without a lock or mutation rights.</summary>
public interface IUserAnalysisCoverageReader {
    Task<IReadOnlyList<AnalysisCoverage>> ReadCurrentCoverageAsync(UserId userId, DateTime fromUtc,
        DateTime untilUtc, CancellationToken cancellationToken);
}
