using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Images.Service.Contracts.Common;

public interface IPrivateImageUploadService {
    Task<Result<ImageAssetId>> UploadAsync(Guid ownerId, byte[] bytes, string contentType, CancellationToken cancellationToken);
}
