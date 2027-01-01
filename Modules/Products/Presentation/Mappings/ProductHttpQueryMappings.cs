using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetProductById;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.Products.Application.Queries.GetPublicProduct;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Presentation.Requests;

namespace FoodDiary.Modules.Products.Presentation.Mappings;

public static class ProductHttpQueryMappings {
    extension(GetProductsHttpQuery query) {
        public GetProductsQuery ToQuery(Guid userId) {
            return new GetProductsQuery(
                userId,
                Math.Max(query.Page, 1),
                Math.Clamp(query.Limit, 1, 100),
                SanitizeSearch(query.Search),
                query.IncludePublic,
                ParseCsv(query.ProductTypes),
                NormalizeNonNegative(query.CaloriesFrom),
                NormalizeNonNegative(query.CaloriesTo),
                query.HasImage,
                SanitizeSearch(query.Barcode));
        }
    }

    extension(GetProductsOverviewHttpQuery query) {
        public GetProductsOverviewQuery ToQuery(Guid userId) {
            return new GetProductsOverviewQuery(
                userId,
                Math.Max(query.Page, 1),
                Math.Clamp(query.Limit, 1, 100),
                SanitizeSearch(query.Search),
                query.IncludePublic,
                Math.Clamp(query.RecentLimit, 1, 50),
                Math.Clamp(query.FavoriteLimit, 0, 50),
                ParseCsv(query.ProductTypes),
                NormalizeNonNegative(query.CaloriesFrom),
                NormalizeNonNegative(query.CaloriesTo),
                query.HasImage,
                query.FavoritesOnly,
                query.RepeatPortionsOnly);
        }
    }

    extension(GetRecentProductsHttpQuery query) {
        public GetRecentProductsQuery ToQuery(Guid userId) {
            return new GetRecentProductsQuery(userId, Math.Clamp(query.Limit, 1, 50), query.IncludePublic);
        }
    }

    extension(Guid id) {
        public GetPublicProductQuery ToPublicProductQuery() => new(new ProductId(id));

        public GetProductByIdQuery ToQuery(Guid userId) {
            return new GetProductByIdQuery(userId, id);
        }
    }

    private static string? SanitizeSearch(string? search) {
        return string.IsNullOrWhiteSpace(search) ? null : search.Trim();
    }

    private static IReadOnlyCollection<string>? ParseCsv(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string[] values = [.. value
            .Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)];

        return values.Length > 0 ? values : null;
    }

    private static double? NormalizeNonNegative(double? value) =>
        value is >= 0 ? value : null;
}
