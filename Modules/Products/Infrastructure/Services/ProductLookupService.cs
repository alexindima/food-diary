using System.Collections.ObjectModel;
using System.Linq.Expressions;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Products.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Products.Infrastructure.Services;

internal sealed class ProductLookupService(ProductsDbContext context, Func<CancellationToken, Task> synchronizeTransactionAsync)
    : IProductShoppingReadService, IProductMeasurementReadService, IProductNutritionReadService {
    Task<IReadOnlyDictionary<ProductId, ProductShoppingSnapshot>> IProductShoppingReadService.GetAccessibleByIdsAsync(
        IEnumerable<ProductId> ids, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync(ids, userId, p => new ProductShoppingSnapshot(p.Id, p.Name, p.BaseUnit, p.Category), item => item.Id, cancellationToken);

    Task<IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot>> IProductMeasurementReadService.GetAccessibleByIdsAsync(
        IEnumerable<ProductId> ids, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync(ids, userId, p => new ProductMeasurementSnapshot(p.Id, p.BaseUnit, p.MeasurementRevision), item => item.Id, cancellationToken);

    Task<IReadOnlyDictionary<ProductId, ProductNutritionSnapshot>> IProductNutritionReadService.GetAccessibleByIdsAsync(
        IEnumerable<ProductId> ids, UserId userId, CancellationToken cancellationToken) =>
        ReadAsync(ids, userId, p => new ProductNutritionSnapshot(
            p.Id, p.Name, p.ImageUrl, p.BaseUnit, p.BaseAmount, p.CaloriesPerBase, p.ProteinsPerBase,
            p.FatsPerBase, p.CarbsPerBase, p.FiberPerBase, p.AlcoholPerBase, p.UnknownNutrients, p.MeasurementRevision),
            item => item.Id, cancellationToken);

    private async Task<IReadOnlyDictionary<ProductId, T>> ReadAsync<T>(
        IEnumerable<ProductId> ids, UserId userId, Expression<Func<Product, T>> projection,
        Func<T, ProductId> key, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        ProductId[] distinctIds = [.. ids.Distinct()];
        if (distinctIds.Length == 0) {
            return ReadOnlyDictionary<ProductId, T>.Empty;
        }

        await synchronizeTransactionAsync(cancellationToken);
        return await context.Products.AsNoTracking()
            .Where(p => Enumerable.Contains(distinctIds, p.Id) && (p.UserId == userId || p.Visibility == Visibility.Public))
            .Select(projection)
            .ToDictionaryAsync(key, cancellationToken);
    }
}
