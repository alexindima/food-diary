using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.RecentItems.Application.Queries.ReadRecentProducts;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Testing;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.ReadFavoriteProductOverview;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.ReadProductFavoriteStatus;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Models;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Products.Application.Commands.CreateProduct;
using FoodDiary.Modules.Products.Application.Commands.UpdateProduct;

using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.RecentItems.Application.Abstractions.Common;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Tests.CentralRelocated;

[ExcludeFromCodeCoverage]
public partial class ProductsFeatureTests {

    private static IProductMutationTransactionRunner ProductTransactionRunner { get; } =
        new ImmediateProductMutationTransactionRunner();

    private static GetProductsOverviewQueryHandler CreateProductsOverviewHandler(
        IProductOverviewReadService overviewReadService,
        StubRecentItemRepository recentRepository,
        StubFavoriteProductRepository favoriteRepository,
        ICurrentUserAccessService currentUserAccessService) =>
        new(
            overviewReadService,
            new RecentProductLoader(RequestTestSender.Create(new ReadRecentProductsQueryHandler(recentRepository)), overviewReadService),
            RequestTestSender.Create(new ReadFavoriteProductOverviewQueryHandler(favoriteRepository), new ReadProductFavoriteStatusQueryHandler(favoriteRepository)),
            currentUserAccessService, new TestReadSnapshot(), TimeProvider.System);

    private static GetRecentProductsQueryHandler CreateRecentProductsHandler(
        StubRecentItemRepository recentRepository,
        IProductOverviewReadService overviewReadService) =>
        new(new RecentProductLoader(RequestTestSender.Create(new ReadRecentProductsQueryHandler(recentRepository)), overviewReadService),
            Substitute.For<ICurrentUserAccessService>(), new TestReadSnapshot());

    [ExcludeFromCodeCoverage]
    private sealed class ImmediateProductMutationTransactionRunner : IProductMutationTransactionRunner {
        public Task FlushImageReferencesAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<T> ExecuteAsync<T>(
            Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) =>
            operation(cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoopProductRepository : IProductRepository {
        public Product? LastAddedProduct { get; private set; }

        public Task<Product> AddAsync(Product product, CancellationToken cancellationToken = default) {
            LastAddedProduct = product;
            return Task.FromResult(product);
        }

        public Task<Product?> GetByIdAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<Product?>(null);

        public Task<IReadOnlyDictionary<ProductId, Product>> GetByIdsAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, Product>>(new Dictionary<ProductId, Product>());

        public Task<int> GetUsageCountAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(0);

        public Task UpdateAsync(Product product, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task DeleteAsync(Product product, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleProductRepository(Product product) : IProductRepository {
        public bool DeleteCalled { get; private set; }
        public bool UpdateCalled { get; private set; }
        public bool GetByIdForUpdateCalled { get; private set; }
        public Product? LastAddedProduct { get; private set; }

        public Task<Product> AddAsync(Product product, CancellationToken cancellationToken = default) {
            LastAddedProduct = product;
            return Task.FromResult(product);
        }

        public Task<Product?> GetByIdAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<Product?>(
                id == product.Id && (userId == product.UserId || (includePublic && product.Visibility == Visibility.Public))
                    ? product
                    : null);

        public Task<Product?> GetByIdForUpdateAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) {
            GetByIdForUpdateCalled = true;
            return GetByIdAsync(id, userId, includePublic, cancellationToken);
        }

        public Task<IReadOnlyDictionary<ProductId, Product>> GetByIdsAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<int> GetUsageCountAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(0);

        public Task UpdateAsync(Product product, CancellationToken cancellationToken = default) {
            UpdateCalled = true;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(Product product, CancellationToken cancellationToken = default) {
            DeleteCalled = true;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingCleanupService(string? errorCode = null) : IImageAssetCleanupService {
        public List<ImageAssetId> RequestedAssetIds { get; } = [];

        public Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAssetId assetId, CancellationToken cancellationToken = default) {
            RequestedAssetIds.Add(assetId);
            return Task.FromResult(errorCode is null
                ? DeleteImageAssetResult.Success
                : new DeleteImageAssetResult.Refused(errorCode));
        }

    }

    [ExcludeFromCodeCoverage]
    private sealed class OverviewProductReadService(
        IReadOnlyList<(Product Product, int UsageCount)>? pagedItems = null,
        IReadOnlyDictionary<ProductId, (Product Product, int UsageCount)>? productsByIdWithUsage = null) : IProductOverviewReadService {
        private readonly IReadOnlyList<(Product Product, int UsageCount)> _pagedItems = pagedItems ?? [];
        private readonly IReadOnlyDictionary<ProductId, (Product Product, int UsageCount)> _productsByIdWithUsage = productsByIdWithUsage ?? new Dictionary<ProductId, (Product Product, int UsageCount)>();

        public Task<(IReadOnlyList<ProductOverviewReadItem> Items, int TotalItems)> GetPagedAsync(
            UserId userId,
            bool includePublic,
            int page,
            int limit,
            ProductQueryFilters filters,
            CancellationToken cancellationToken = default) {
            var filtered = _pagedItems
                .Where(item => filters.ProductTypes?.Contains(item.Product.ProductType) != false)
                .Select(item => ToReadItem(item.Product, item.UsageCount, userId))
                .ToList();
            return Task.FromResult(((IReadOnlyList<ProductOverviewReadItem>)filtered, filtered.Count));
        }

        public Task<IReadOnlyList<ProductOverviewReadItem>> GetRecentPortionsAsync(
            UserId userId, DateTime asOfUtc, int limit, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public async Task<ProductOverviewReadItem?> GetDetailAsync(
            ProductId id, UserId userId, DateTime asOfUtc, CancellationToken cancellationToken = default) {
            IReadOnlyDictionary<ProductId, ProductOverviewReadItem> items = await GetByIdsWithUsageAsync([id], userId, includePublic: true, cancellationToken);
            return items.GetValueOrDefault(id);
        }

        public Task<IReadOnlyDictionary<ProductId, ProductOverviewReadItem>> GetByIdsWithUsageAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) {
            var idSet = ids.ToHashSet();
            var filtered = _productsByIdWithUsage
                .Where(pair => idSet.Contains(pair.Key))
                .ToDictionary(pair => pair.Key, pair => ToReadItem(pair.Value.Product, pair.Value.UsageCount, userId));
            return Task.FromResult<IReadOnlyDictionary<ProductId, ProductOverviewReadItem>>(filtered);
        }

        private static ProductOverviewReadItem ToReadItem(Product product, int usageCount, UserId userId) {
            ProductModel model = product.ToModel(usageCount, product.UserId == userId);
            return new ProductOverviewReadItem(
                product.Id,
                product.UserId,
                model.Barcode,
                model.Name,
                model.Brand,
                product.ProductType,
                model.Category,
                model.Description,
                model.Comment,
                model.ImageUrl,
                product.ImageAssetId,
                product.BaseUnit,
                model.BaseAmount,
                model.DefaultPortionAmount,
                model.CaloriesPerBase,
                model.ProteinsPerBase,
                model.FatsPerBase,
                model.CarbsPerBase,
                model.FiberPerBase,
                model.AlcoholPerBase,
                model.UsageCount,
                product.Visibility,
                model.CreatedAt,
                model.IsOwnedByCurrentUser,
                model.QualityScore,
                model.QualityGrade,
                model.UsdaFdcId);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class OverviewProductRepository(
        IReadOnlyList<(Product Product, int UsageCount)>? pagedItems = null,
        IReadOnlyDictionary<ProductId, (Product Product, int UsageCount)>? productsByIdWithUsage = null) : IProductRepository {
        private readonly IReadOnlyList<(Product Product, int UsageCount)> _pagedItems = pagedItems ?? [];
        private readonly IReadOnlyDictionary<ProductId, (Product Product, int UsageCount)> _productsByIdWithUsage = productsByIdWithUsage ?? new Dictionary<ProductId, (Product Product, int UsageCount)>();

        public Task<Product> AddAsync(Product product, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<Product?> GetByIdAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<Product?>(_pagedItems.Select(x => x.Product).FirstOrDefault(x => x.Id == id && x.UserId == userId));

        public Task<IReadOnlyDictionary<ProductId, Product>> GetByIdsAsync(
            IEnumerable<ProductId> ids,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, Product>>(new Dictionary<ProductId, Product>());

        public Task<int> GetUsageCountAsync(
            ProductId id,
            UserId userId,
            bool includePublic = true,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_pagedItems.FirstOrDefault(item => item.Product.Id == id).UsageCount);

        public Task UpdateAsync(Product product, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task DeleteAsync(Product product, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubRecentItemRepository(IReadOnlyList<RecentProductUsage> recentProducts) : IRecentItemRepository {
        public int GetRecentProductsCallCount { get; private set; }

        public Task RegisterUsageAsync(
            UserId userId,
            IReadOnlyCollection<ProductId> productIds,
            IReadOnlyCollection<RecipeId> recipeIds,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<IReadOnlyList<RecentProductUsage>> GetRecentProductsAsync(
            UserId userId,
            int limit,
            CancellationToken cancellationToken = default) {
            GetRecentProductsCallCount++;
            return Task.FromResult<IReadOnlyList<RecentProductUsage>>(recentProducts.Take(limit).ToList());
        }

        public Task<IReadOnlyList<RecentRecipeUsage>> GetRecentRecipesAsync(
            UserId userId,
            int limit,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubFavoriteProductRepository(IReadOnlyList<FavoriteProduct> favorites, Product? source = null) : IFavoriteProductRepository, IFavoriteProductQuery {
        public Task<(IReadOnlyList<FavoriteProductReadModel> Items, int Total)> GetPageReadModelsAsync(UserId userId, int page, int limit, string? search, CancellationToken cancellationToken = default) =>
            Task.FromResult<(IReadOnlyList<FavoriteProductReadModel>, int)>((favorites.Skip((page - 1) * limit).Take(limit).Select(ToReadModel).ToArray(), favorites.Count));
        public Task<IReadOnlyDictionary<ProductId, (Guid Id, DateTime CreatedAtUtc, double? PreferredPortionAmount)>> GetIdsByProductAsync(
            UserId userId, IReadOnlyCollection<ProductId> productIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, (Guid, DateTime, double?)>>(favorites
                .Where(f => f.UserId == userId && productIds.Contains(f.ProductId))
                .ToDictionary(f => f.ProductId, f => (f.Id.Value, f.CreatedAtUtc, f.PreferredPortionAmount)));
        public Task<IReadOnlyList<FavoriteProductReadModel>> GetByProductIdsReadModelsAsync(UserId userId, IReadOnlyCollection<ProductId> productIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteProductReadModel>>(favorites.Where(f => productIds.Contains(f.ProductId)).Select(ToReadModel).ToArray());
        public Task<IReadOnlyList<FavoriteProductId>> GetAccessibleIdsAsync(UserId userId, FavoriteProductId? favoriteId = null, IReadOnlyCollection<ProductId>? sourceIds = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<FavoriteProduct> AddAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task DeleteAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<FavoriteProduct?> GetByIdAsync(FavoriteProductId id, UserId userId, bool asTracking = false, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<FavoriteProduct?> GetByProductIdAsync(ProductId productId, UserId userId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<bool> ExistsByProductIdAsync(ProductId productId, UserId userId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyDictionary<ProductId, FavoriteProduct>> GetByProductIdsAsync(UserId userId, IReadOnlyCollection<ProductId> productIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, FavoriteProduct>>(favorites.Where(f => productIds.Contains(f.ProductId)).ToDictionary(f => f.ProductId));
        public Task<IReadOnlyList<FavoriteProduct>> GetAllAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(favorites);
        public Task<IReadOnlyList<FavoriteProductReadModel>> GetAllReadModelsAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteProductReadModel>>([.. favorites.Select(ToReadModel)]);

        private FavoriteProductReadModel ToReadModel(FavoriteProduct favorite) =>
            new(
                favorite.Id.Value,
                favorite.ProductId.Value,
                favorite.UserId.Value,
                favorite.Name,
                favorite.CreatedAtUtc,
                source!.Name,
                source!.Brand,
                source!.Barcode,
                source!.UserId == favorite.UserId ? source!.Comment : null,
                source!.ImageUrl,
                source!.CaloriesPerBase,
                source!.ProteinsPerBase,
                source!.FatsPerBase,
                source!.CarbsPerBase,
                source!.FiberPerBase,
                source!.AlcoholPerBase,
                source!.ProductType,
                source!.BaseUnit,
                favorite.PreferredPortionAmount,
                source!.DefaultPortionAmount,
                source!.UserId.Value);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubUserRepository(User user) : ICurrentUserAccessService {
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Error? error = user switch {
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error);
        }
    }

    private static Product CreateProduct(UserId userId, string name, string? imageUrl = null) =>
        Product.Create(
            userId,
            name,
            MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 80,
            proteinsPerBase: 5,
            fatsPerBase: 2,
            carbsPerBase: 10,
            fiberPerBase: 1,
            alcoholPerBase: 0,
            imageUrl: imageUrl,
            visibility: Visibility.Private);

    private static CreateProductCommand CreateProductCommand(
        Guid? userId,
        string productType = "Other",
        string baseUnit = "G",
        string visibility = "Private") =>
        new(
            userId,
            Barcode: null,
            Name: "Apple",
            Brand: null,
            ProductType: productType,
            Category: null,
            Description: null,
            Comment: null,
            ImageUrl: null,
            ImageAssetId: null,
            BaseUnit: baseUnit,
            BaseAmount: 100,
            DefaultPortionAmount: 100,
            CaloriesPerBase: 52,
            ProteinsPerBase: 0.3,
            FatsPerBase: 0.2,
            CarbsPerBase: 14,
            FiberPerBase: 2.4,
            AlcoholPerBase: 0,
            Visibility: visibility);

    private static UpdateProductCommand CreateUpdateProductCommand(
        Guid? userId,
        Guid productId,
        string? name = null,
        string? baseUnit = null,
        Guid? imageAssetId = null,
        string? visibility = null) =>
        new(
            userId,
            productId,
            Barcode: null,
            ClearBarcode: false,
            Name: name,
            Brand: null,
            ClearBrand: false,
            ProductType: null,
            Category: null,
            ClearCategory: false,
            Description: null,
            ClearDescription: false,
            Comment: null,
            ClearComment: false,
            ImageUrl: null,
            ClearImageUrl: false,
            ImageAssetId: imageAssetId,
            ClearImageAssetId: false,
            BaseUnit: baseUnit,
            BaseAmount: null,
            DefaultPortionAmount: null,
            CaloriesPerBase: null,
            ProteinsPerBase: null,
            FatsPerBase: null,
            CarbsPerBase: null,
            FiberPerBase: null,
            AlcoholPerBase: null,
            Visibility: visibility);

    private static UpdateProductCommand CreateFullProductUpdateCommand(
        Guid userId,
        Guid productId,
        Guid imageAssetId) =>
        new(
            userId,
            productId,
            Barcode: "222",
            ClearBarcode: false,
            Name: "Updated apple",
            Brand: null,
            ClearBrand: true,
            ProductType: nameof(ProductType.Dairy),
            Category: null,
            ClearCategory: true,
            Description: "Fresh description",
            ClearDescription: false,
            Comment: null,
            ClearComment: true,
            ImageUrl: "https://ignored.example/manual.jpg",
            ClearImageUrl: false,
            ImageAssetId: imageAssetId,
            ClearImageAssetId: false,
            BaseUnit: nameof(MeasurementUnit.Pcs),
            BaseAmount: 1,
            DefaultPortionAmount: 2,
            CaloriesPerBase: 80,
            ProteinsPerBase: 1.1,
            FatsPerBase: 0.5,
            CarbsPerBase: 20,
            FiberPerBase: 3,
            AlcoholPerBase: 0,
            Visibility: nameof(Visibility.Public));
}
