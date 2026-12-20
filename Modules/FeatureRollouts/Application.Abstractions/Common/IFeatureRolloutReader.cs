using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;

namespace FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;

public interface IFeatureRolloutReader {
    /// <summary>Reads the requested settings and membership together. Only active accounts can use a feature.</summary>
    Task<FeatureRolloutSnapshot?> ReadAsync(Guid userId, IReadOnlyCollection<string> keys, CancellationToken cancellationToken);

    /// <summary>Administration also includes inactive accounts. An unknown user has no membership state.</summary>
    Task<bool?> GetTesterAsync(Guid userId, CancellationToken cancellationToken);
}
