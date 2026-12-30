using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Products;

public sealed class ProductUsageQuery(ICompositionReadContext context) : IProductUsageQuery {
    public async Task<int> GetUsageCountAsync(
        ProductId id,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) =>
        await context.Products
            .AsNoTracking()
            .Where(p => p.Id == id && (includePublic
                ? p.UserId == userId || p.Visibility == Visibility.Public
                : p.UserId == userId))
            .Select(p => context.MealItems.AsNoTracking().Count(item => item.ProductId == p.Id) +
                context.RecipeIngredients.AsNoTracking().Count(ingredient => ingredient.ProductId == p.Id) +
                context.MealPlans.AsNoTracking().SelectMany(plan => plan.Days).SelectMany(day => day.Products)
                    .Count(item => item.ProductId == p.Id))
            .SingleOrDefaultAsync(cancellationToken);

}
