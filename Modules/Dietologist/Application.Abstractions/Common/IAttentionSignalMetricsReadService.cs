using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IAttentionSignalMetricsReadService {
    Task<IReadOnlyList<AttentionSignalMetricsReadModel>> GetAsync(
        IReadOnlyCollection<AttentionSignalScope> clients,
        DateTime nowUtc,
        int lookbackDays,
        CancellationToken cancellationToken = default);
}
