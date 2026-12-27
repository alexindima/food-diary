using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Application.Commands.UpdateProduct;
using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedProductsContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task ExternalCover_ReplacingManagedImagesPersistsExplicitUrlAsync(bool gallery, bool explicitEmpty) {
        const string external = "https://cdn.example.test/other.jpg";
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("external-cover@example.test", "hash");
        Product product = CreateProduct(user);
        var old = ImageAsset.Create(user.Id, "old/cover.jpg", "https://example.test/old/cover.jpg");
        old.Confirm();
        if (gallery) {
            product.ReplaceImages([new ProductImage(old.Id, old.Url, 0)]);
        } else {
            product.UpdateMedia(imageUrl: old.Url, imageAssetId: old.Id);
        }
        database.AddRange(user, product, old);
        await database.SaveChangesAsync();
        database.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!);
        IImageAssetCleanupService cleanup = Substitute.For<IImageAssetCleanupService>();
        IImageAssetAccessService images = Substitute.For<IImageAssetAccessService>();
        images.ResolveOptionalAsync(assetId: null, user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success<ImageAssetReadModel?>(value: null));
        var handler = new UpdateProductCommandHandler(provider.GetRequiredService<IProductWriteRepository>(),
            provider.GetRequiredService<IProductReadRepository>(), cleanup, Substitute.For<ICurrentUserAccessService>(),
            images, provider.GetRequiredService<IProductMutationTransactionRunner>());
        var change = new UpdateProductCommand(user.Id.Value, product.Id.Value, Barcode: null, ClearBarcode: false,
            Name: null, Brand: null, ClearBrand: false, ProductType: null, Category: null, ClearCategory: false,
            Description: null, ClearDescription: false, Comment: null, ClearComment: false, ImageUrl: external,
            ClearImageUrl: false, ImageAssetId: null, ClearImageAssetId: true, BaseUnit: null, BaseAmount: null,
            DefaultPortionAmount: null, CaloriesPerBase: null, ProteinsPerBase: null, FatsPerBase: null, CarbsPerBase: null,
            FiberPerBase: null, AlcoholPerBase: null, Visibility: null) {
            ExpectedRevision = product.ToModel(isOwnedByCurrentUser: true).Revision,
            ImageAssetIds = explicitEmpty ? [] : null,
        };
        ProductModel response = ResultAssert.Success(await handler.Handle(change, CancellationToken.None));
        Product saved = await database.Products.AsNoTracking().SingleAsync(item => item.Id == product.Id);
        Assert.Equal(external, saved.ImageUrl);
        Assert.Equal(external, response.ImageUrl);
        Assert.Empty(saved.Images);
        Assert.Null(saved.ImageAssetId);
        await cleanup.Received(1).DeleteIfUnusedAsync(old.Id, Arg.Any<CancellationToken>());
    }
}
