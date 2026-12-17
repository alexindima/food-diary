using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Contracts.Common;

using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Domain.Entities;

namespace FoodDiary.Modules.Products.Application.Commands.UpdateProduct;

public sealed class UpdateProductCommandHandler(
    IProductWriteRepository productRepository,
    IProductReadRepository productReadRepository,
    IImageAssetCleanupService imageAssetCleanupService,
    ICurrentUserAccessService currentUserAccessService,
    IImageAssetAccessService imageAssetAccessService,
    IProductMutationTransactionRunner transactionRunner)
    : ICommandHandler<UpdateProductCommand, Result<ProductModel>> {
    public async Task<Result<ProductModel>>
        Handle(UpdateProductCommand command, CancellationToken cancellationToken) {
        Result<ProductUpdateValues> valuesResult = await ProductUpdateValuePreparer.PrepareAsync(
            command,
            currentUserAccessService,
            imageAssetAccessService,
            cancellationToken);
        if (valuesResult.IsFailure) {
            return Result.Failure<ProductModel>(valuesResult.Error);
        }

        return await transactionRunner.ExecuteAsync(
            token => UpdateAsync(command, valuesResult.Value, token),
            cancellationToken);
    }

    private async Task<Result<ProductModel>> UpdateAsync(
        UpdateProductCommand command,
        ProductUpdateValues values,
        CancellationToken cancellationToken) {
        Product? product = await productRepository.GetByIdForUpdateAsync(
            values.ProductId,
            values.UserId,
            includePublic: false,
            cancellationToken: cancellationToken);
        if (product is null) {
            return Result.Failure<ProductModel>(ProductErrors.NotAccessible(command.ProductId));
        }
        // Legacy clients can edit scalar fields and a standalone cover. A cover
        // command also replaces the gallery once the product has gallery rows.
        bool replacesCover = command.ImageAssetId.HasValue || command.ClearImageAssetId || command.ClearImageUrl;
        if ((command.ImageAssetIds is not null || (replacesCover && product.Images.Count > 0)) &&
            string.IsNullOrWhiteSpace(command.ExpectedRevision)) {
            return Result.Failure<ProductModel>(Errors.Validation.Invalid(
                nameof(command.ExpectedRevision), "The original product revision is required to replace the gallery."));
        }
        if (command.ExpectedRevision is { } revision &&
            !string.Equals(revision, product.ToModel(isOwnedByCurrentUser: true).Revision, StringComparison.Ordinal)) {
            return Result.Failure<ProductModel>(ProductErrors.RevisionConflict);
        }
        if (product.Images.Count > 0 && !replacesCover && command.ImageAssetIds is null &&
            command.ImageUrl is not null && !string.Equals(command.ImageUrl, product.ImageUrl, StringComparison.Ordinal)) {
            return Result.Failure<ProductModel>(Errors.Validation.Invalid(
                nameof(command.ImageUrl), "Select an image asset to change the gallery cover."));
        }

        int usageCount = await productReadRepository.GetUsageCountAsync(
            product.Id,
            product.UserId,
            includePublic: false,
            cancellationToken);
        if (usageCount > 0 && !IsVisibilityOnlyUpdate(command)) {
            return Result.Failure<ProductModel>(Errors.Validation.Invalid(
                nameof(command.ProductId),
                "Product is already used in meals or recipes and cannot be updated"));
        }

        Result limitsResult = ProductUpdateLimitValidator.Validate(product, command, values);
        if (limitsResult.IsFailure) {
            return Result.Failure<ProductModel>(limitsResult.Error);
        }

        var previousImages = product.Images.Select(image => image.ImageAssetId).ToHashSet();
        if (product.ImageAssetId is { } coverId) { previousImages.Add(coverId); }
        DateTime? modifiedOnBefore = product.ModifiedOnUtc;
        ProductUpdateApplier.Apply(product, command, values);
        if (values.Images is { } images) {
            product.ReplaceImages(images);
        } else if (replacesCover) {
            product.ReplaceImages(values.ImageAssetId is { } imageId && values.ImageUrl is { } imageUrl
                ? [new ProductImage(imageId, imageUrl, 0)] : []);
        }
        if (product.ModifiedOnUtc != modifiedOnBefore) {
            await productRepository.UpdateAsync(product, cancellationToken);
            previousImages.ExceptWith(product.Images.Select(image => image.ImageAssetId));
            if (product.ImageAssetId is { } currentCover) {
                previousImages.Remove(currentCover);
            }
            if (previousImages.Count > 0) {
                await transactionRunner.FlushImageReferencesAsync(cancellationToken);
                foreach (ImageAssetId removed in previousImages.OrderBy(id => id.Value)) {
                    await imageAssetCleanupService.DeleteIfUnusedAsync(removed, cancellationToken);
                }
            }
        }

        return Result.Success(product.ToModel(isOwnedByCurrentUser: true));
    }

    // Visibility does not alter historical meal/recipe quantities or nutrition.
    // Any accompanying content edit still follows the existing usage restriction.
    private static bool IsVisibilityOnlyUpdate(UpdateProductCommand command) => command is {
        Visibility: not null,
        Barcode: null, ClearBarcode: false,
        Name: null,
        Brand: null, ClearBrand: false,
        ProductType: null,
        Category: null, ClearCategory: false,
        Description: null, ClearDescription: false,
        Comment: null, ClearComment: false,
        ImageUrl: null, ClearImageUrl: false,
        ImageAssetId: null, ClearImageAssetId: false, ImageAssetIds: null,
        BaseUnit: null, BaseAmount: null, DefaultPortionAmount: null,
        CaloriesPerBase: null, ProteinsPerBase: null, FatsPerBase: null,
        CarbsPerBase: null, FiberPerBase: null, AlcoholPerBase: null, UnknownNutrients: null,
    };

}
