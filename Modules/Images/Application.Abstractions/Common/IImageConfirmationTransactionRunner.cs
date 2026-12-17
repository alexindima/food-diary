using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Abstractions.Common;

public interface IImageConfirmationTransactionRunner {
    /// <summary>Run once outside any transaction, excluding competing writers, deletion and ownership changes.</summary>
    Task<T> WithStorageLeaseAsync<T>(ImageAssetId assetId, UserId ownerId, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);

    /// <summary>Finalize under a row lock. The callback may be retried and must only perform database work.</summary>
    Task<T> ExecuteSerializedAsync<T>(ImageAssetId assetId, Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default);
}
