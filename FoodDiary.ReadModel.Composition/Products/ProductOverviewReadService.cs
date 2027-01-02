using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Products;

public sealed class ProductOverviewReadService(ICompositionReadContext context) : IProductOverviewReadService {
    private const string LikeEscapeCharacter = "\\";

    public async Task<(IReadOnlyList<ProductOverviewReadItem> Items, int TotalItems)> GetPagedAsync(
        UserId userId,
        bool includePublic,
        int page,
        int limit,
        ProductQueryFilters filters,
        CancellationToken cancellationToken = default) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);

        string? search = string.IsNullOrWhiteSpace(filters.Search) ? null : EscapeLikePattern(filters.Search.Trim());
        IQueryable<Product> visible = CreateBaseQuery(userId, includePublic).AsNoTracking();
        IQueryable<Product> query = filters.Barcode is { } barcode
            ? visible.Where(product => product.Barcode == barcode)
            : ApplyFilters(visible, userId, filters, search);

        List<ProductOverviewReadRow> rows = await ProjectRows(OrderProducts(query, search, filters, userId)
                .AsNoTracking()
                .Skip((pageNumber - 1) * pageSize)
                .Take(pageSize))
            .ToListAsync(cancellationToken);

        int totalItems = pageNumber == 1 && rows.Count < pageSize
            ? rows.Count
            : await query.AsNoTracking().CountAsync(cancellationToken);
        Dictionary<ProductId, double?>? amounts = null;
        if (rows.Count > 0 && filters.PortionsAsOfUtc is { } asOfUtc) {
            List<LatestPortion> portions = await GetLatestPortionsAsync(
                userId, asOfUtc, rows.Count, [.. rows.Select(row => row.Id)], cancellationToken);
            amounts = portions.ToDictionary(portion => portion.ProductId, portion => (double?)portion.Amount);
        }
        return (rows.ConvertAll(row => ToReadItem(row, userId, amounts?.GetValueOrDefault(row.Id))), totalItems);
    }

    public async Task<ProductOverviewReadItem?> GetDetailAsync(
        ProductId id, UserId userId, DateTime asOfUtc, CancellationToken cancellationToken = default) {
        ProductOverviewReadRow? row = await ProjectRows(CreateBaseQuery(userId, includePublic: true).AsNoTracking()
                .Where(product => product.Id == id))
            .SingleOrDefaultAsync(cancellationToken);
        if (row is null) {
            return null;
        }

        List<LatestPortion> portions = await GetLatestPortionsAsync(userId, asOfUtc, 1, [id], cancellationToken);
        return ToReadItem(row, userId, portions.SingleOrDefault()?.Amount);
    }

    public async Task<IReadOnlyList<ProductOverviewReadItem>> GetRecentPortionsAsync(
        UserId userId,
        DateTime asOfUtc,
        int limit,
        CancellationToken cancellationToken = default) {
        List<LatestPortion> latest = await GetLatestPortionsAsync(
            userId, asOfUtc, Math.Clamp(limit, 1, 50), productIds: null, cancellationToken);
        IReadOnlyDictionary<ProductId, ProductOverviewReadItem> products = await GetByIdsWithUsageAsync(
            latest.Select(item => item.ProductId), userId, includePublic: true, cancellationToken);
        return [.. latest.Where(item => products.ContainsKey(item.ProductId))
            .Select(item => products[item.ProductId] with { LastPortionAmount = item.Amount })];
    }

    private async Task<List<LatestPortion>> GetLatestPortionsAsync(
        UserId userId, DateTime asOfUtc, int limit, ProductId[]? productIds, CancellationToken cancellationToken) {
        // RecentItems also tracks non-diary usage and can outlive a deleted or edited meal.
        // Rank actual diary lines before loading product details in the same read snapshot.
        IQueryable<Product> products = CreateBaseQuery(userId, includePublic: true).AsNoTracking();
        if (productIds is not null) {
            products = products.Where(product => Enumerable.Contains(productIds, product.Id));
        }
        var matches =
            from item in context.MealItems.AsNoTracking()
            join product in products on item.ProductId equals product.Id
            where item.Meal.UserId == userId && item.Meal.Date <= asOfUtc && item.RecipeId == null &&
                item.Amount > 0 && item.Amount <= ProductUnitQuantity.MaxValue &&
                item.SnapshotProductRevision == product.MeasurementRevision &&
                ((item.SnapshotUnit == nameof(MeasurementUnit.G) && product.BaseUnit == MeasurementUnit.G) ||
                 (item.SnapshotUnit == nameof(MeasurementUnit.Ml) && product.BaseUnit == MeasurementUnit.Ml) ||
                 (item.SnapshotUnit == nameof(MeasurementUnit.Pcs) && product.BaseUnit == MeasurementUnit.Pcs))
            select new { ProductId = product.Id, item.Meal.Date, item.CreatedOnUtc, item.Id, item.Amount };

        return await matches.GroupBy(item => item.ProductId)
            .Select(group => new {
                ProductId = group.Key,
                Date = group.Max(item => item.Date),
                Amount = group.OrderByDescending(item => item.Date)
                    .ThenByDescending(item => item.CreatedOnUtc)
                    .ThenByDescending(item => item.Id)
                    .Select(item => item.Amount).First(),
            })
            .OrderByDescending(item => item.Date).ThenBy(item => item.ProductId)
            .Take(limit)
            .Select(item => new LatestPortion(item.ProductId, item.Amount))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<ProductId, ProductOverviewReadItem>> GetByIdsWithUsageAsync(
        IEnumerable<ProductId> ids,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) {
        var productIds = ids.Distinct().ToList();
        if (productIds.Count == 0) {
            return new Dictionary<ProductId, ProductOverviewReadItem>();
        }

        List<ProductOverviewReadRow> rows = await ProjectRows(CreateBaseQuery(userId, includePublic).AsNoTracking()
                .Where(p => productIds.Contains(p.Id)))
            .ToListAsync(cancellationToken);

        return rows.ToDictionary(row => row.Id, row => ToReadItem(row, userId));
    }

    private IQueryable<Product> CreateBaseQuery(UserId userId, bool includePublic) =>
        context.Products
            .AsNoTracking()
            .Where(includePublic
                ? p => p.UserId == userId || p.Visibility == Visibility.Public
                : p => p.UserId == userId);

    private IQueryable<Product> ApplyFilters(IQueryable<Product> query, UserId userId, ProductQueryFilters filters, string? search) {
        if (filters.FavoritesOnly) {
            query = query.AsNoTracking().Where(product => context.FavoriteProducts.AsNoTracking()
                .Any(favorite => favorite.UserId == userId && favorite.ProductId == product.Id));
        }

        if (search is not null) {
            string pattern = $"%{search}%";
            query = query.AsNoTracking().Where(p =>
                EF.Functions.ILike(p.Name, pattern, LikeEscapeCharacter) ||
                (p.UsdaEnglishName != null && EF.Functions.ILike(p.UsdaEnglishName, pattern, LikeEscapeCharacter)) ||
                EF.Functions.ILike(p.Brand ?? string.Empty, pattern, LikeEscapeCharacter) ||
                EF.Functions.ILike(p.Category ?? string.Empty, pattern, LikeEscapeCharacter) ||
                EF.Functions.ILike(p.Barcode ?? string.Empty, pattern, LikeEscapeCharacter) ||
                (filters.FavoritesOnly && context.FavoriteProducts.AsNoTracking().Any(favorite =>
                    favorite.UserId == userId && favorite.ProductId == p.Id &&
                    favorite.Name != null && EF.Functions.ILike(favorite.Name, pattern, LikeEscapeCharacter))));
        }

        if (filters.ProductTypes is { Count: > 0 }) {
            query = query.AsNoTracking().Where(p => filters.ProductTypes.Contains(p.ProductType));
        }

        if (filters.CaloriesFrom.HasValue) {
            query = query.AsNoTracking().Where(p => p.CaloriesPerBase >= filters.CaloriesFrom.Value);
        }

        if (filters.CaloriesTo.HasValue) {
            query = query.AsNoTracking().Where(p => p.CaloriesPerBase <= filters.CaloriesTo.Value);
        }

        if (filters.HasImage.HasValue) {
            query = filters.HasImage.Value
                ? query.AsNoTracking().Where(p => p.ImageUrl != null || p.ImageAssetId != null)
                : query.AsNoTracking().Where(p => p.ImageUrl == null && p.ImageAssetId == null);
        }

        return query;
    }

    private static IQueryable<Product> OrderProducts(
        IQueryable<Product> query, string? search, ProductQueryFilters filters, UserId userId) {
        if (filters.Barcode is not null) {
            return query.AsNoTracking().OrderByDescending(product => product.UserId == userId)
                .ThenByDescending(product => product.CreatedOnUtc).ThenBy(product => product.Id);
        }
        if (search is null) {
            return query.AsNoTracking().OrderByDescending(p => p.CreatedOnUtc).ThenBy(p => p.Id);
        }

        ProductCatalogLanguage language = filters.Language;
        string prefix = $"{search}%";
        string anywhere = $"%{search}%";
        return query.AsNoTracking().Select(p => new {
            Product = p,
            ExactBarcode = p.Barcode != null && EF.Functions.ILike(p.Barcode, search, LikeEscapeCharacter),
            NameRank = (EF.Functions.ILike(p.Name, search, LikeEscapeCharacter) ? 1 : 0) +
                    (EF.Functions.ILike(p.Name, prefix, LikeEscapeCharacter) ? 1 : 0) +
                    (EF.Functions.ILike(p.Name, anywhere, LikeEscapeCharacter) ? 1 : 0),
            EnglishRank = (EF.Functions.ILike(p.UsdaEnglishName ?? string.Empty, search, LikeEscapeCharacter) ? 1 : 0) +
                    (EF.Functions.ILike(p.UsdaEnglishName ?? string.Empty, prefix, LikeEscapeCharacter) ? 1 : 0) +
                    (EF.Functions.ILike(p.UsdaEnglishName ?? string.Empty, anywhere, LikeEscapeCharacter) ? 1 : 0),
        })
            .OrderByDescending(match => match.ExactBarcode)
            .ThenByDescending(match => Math.Max(match.NameRank, match.EnglishRank))
            .ThenByDescending(match => match.Product.UsdaEnglishName != null && (
                (language == ProductCatalogLanguage.English && match.EnglishRank > 0 && match.EnglishRank >= match.NameRank) ||
                (language == ProductCatalogLanguage.Russian && match.NameRank > 0 && match.NameRank >= match.EnglishRank)))
            .ThenByDescending(match => match.Product.CreatedOnUtc)
            .ThenBy(match => match.Product.Id)
            .Select(match => match.Product);
    }

    private IQueryable<ProductOverviewReadRow> ProjectRows(IQueryable<Product> query) =>
        query.AsNoTracking().Select(product => new ProductOverviewReadRow(
            product.Id,
            product.UserId,
            product.Barcode,
            product.Name,
            product.Brand,
            product.ProductType,
            product.Category,
            product.Description,
            product.Comment,
            product.ImageUrl,
            product.ImageAssetId,
            product.BaseUnit,
            product.BaseAmount,
            product.DefaultPortionAmount,
            product.CaloriesPerBase,
            product.ProteinsPerBase,
            product.FatsPerBase,
            product.CarbsPerBase,
            product.FiberPerBase,
            product.AlcoholPerBase,
            product.MeasurementRevision,
            product.UnknownNutrients,
            context.MealItems.AsNoTracking().Count(item => item.ProductId == product.Id) +
                context.RecipeIngredients.AsNoTracking().Count(ingredient => ingredient.ProductId == product.Id) +
                context.MealPlans.AsNoTracking().SelectMany(plan => plan.Days).SelectMany(day => day.Products)
                    .Count(item => item.ProductId == product.Id),
            product.Visibility,
            product.CreatedOnUtc,
            product.ModifiedOnUtc,
            product.UsdaFdcId,
            product.UsdaEnglishName,
            product.Images.OrderBy(image => image.Position).Select(image => new ProductImageReadItem(image.ImageAssetId.Value, image.ImageUrl)).ToList()));

    private static ProductOverviewReadItem ToReadItem(ProductOverviewReadRow row, UserId currentUserId, double? lastPortionAmount = null) {
        var quality = FoodQualityScore.Calculate(
            row.CaloriesPerBase,
            row.ProteinsPerBase,
            row.FatsPerBase,
            row.CarbsPerBase,
            row.FiberPerBase,
            row.AlcoholPerBase,
            row.ProductType);
        bool isOwnedByCurrentUser = row.UserId == currentUserId;

        return new ProductOverviewReadItem(
            row.Id,
            row.UserId,
            row.Barcode,
            row.Name,
            row.Brand,
            row.ProductType,
            row.Category,
            row.Description,
            isOwnedByCurrentUser ? row.Comment : null,
            row.ImageUrl,
            row.ImageAssetId,
            row.BaseUnit,
            row.BaseAmount,
            row.DefaultPortionAmount,
            row.CaloriesPerBase,
            row.ProteinsPerBase,
            row.FatsPerBase,
            row.CarbsPerBase,
            row.FiberPerBase,
            row.AlcoholPerBase,
            row.UsageCount,
            row.Visibility,
            row.CreatedOnUtc,
            isOwnedByCurrentUser,
            quality.Score,
            quality.Grade.ToString().ToLowerInvariant(),
            row.UsdaFdcId) {
            Images = row.Images,
            UsdaEnglishName = row.UsdaEnglishName,
            MeasurementRevision = row.MeasurementRevision,
            LastPortionAmount = lastPortionAmount,
            ModifiedOnUtc = row.ModifiedOnUtc,
            UnknownNutrients = row.UnknownNutrients,
        };
    }

    private static string EscapeLikePattern(string value) {
        return value
            .Replace("\\", @"\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }

    private sealed record LatestPortion(ProductId ProductId, double Amount);

    private sealed record ProductOverviewReadRow(
        ProductId Id,
        UserId UserId,
        string? Barcode,
        string Name,
        string? Brand,
        ProductType ProductType,
        string? Category,
        string? Description,
        string? Comment,
        string? ImageUrl,
        ImageAssetId? ImageAssetId,
        MeasurementUnit BaseUnit,
        double BaseAmount,
        double DefaultPortionAmount,
        double CaloriesPerBase,
        double ProteinsPerBase,
        double FatsPerBase,
        double CarbsPerBase,
        double FiberPerBase,
        double AlcoholPerBase,
        int MeasurementRevision,
        ProductNutrient UnknownNutrients,
        int UsageCount,
        Visibility Visibility,
        DateTime CreatedOnUtc,
        DateTime? ModifiedOnUtc,
        int? UsdaFdcId, string? UsdaEnglishName, IReadOnlyList<ProductImageReadItem> Images);
}
