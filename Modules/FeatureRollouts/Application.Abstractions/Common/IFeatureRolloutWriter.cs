using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;

public interface IFeatureRolloutWriter : IWriteCapability {
    /// <summary>Returns the previous membership, or null if the user does not exist.</summary>
    [RequiresTransaction]
    Task<bool?> SetTesterAsync(Guid userId, bool isTester, CancellationToken cancellationToken);

    /// <summary>Returns the previous mode, including the default when no setting exists yet.</summary>
    [RequiresTransaction]
    Task<string> SetModeAsync(string key, string mode, CancellationToken cancellationToken);
}
