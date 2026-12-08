using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Presentation.Plugin;

public sealed class PluginImageImporter(IRecipeCoverFileReader files, IPrivateImageUploadService uploads) : IPluginImageImporter {
    public async Task<Guid?> ImportAsync(Guid owner, PluginImageFile file, CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(file.FileId) || file.FileId.Length > 200 ||
            await files.ReadAsync(file.DownloadUrl, file.MimeType, cancellationToken) is not { } content) {
            return null;
        }

        Result<ImageAssetId> result = await uploads.UploadAsync(owner, content.Bytes, content.ContentType, cancellationToken);
        return result.IsSuccess ? result.Value.Value : null;
    }
}
