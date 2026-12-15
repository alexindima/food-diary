using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Common;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;

internal static class UpdateMealImageCleanup {
    public static async Task DeleteOldImageAssetAsync(
        UpdateMealCommand command,
        ImageAssetId? oldAssetId,
        IImageAssetCleanupService imageAssetCleanupService,
        CancellationToken cancellationToken) {
        bool imageAssetChanged = command.ImageSpecified && oldAssetId?.Value != command.ImageAssetId;

        if (oldAssetId.HasValue && imageAssetChanged) {
            await imageAssetCleanupService.DeleteIfUnusedAsync(oldAssetId.Value, cancellationToken);
        }
    }
}
