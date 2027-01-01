using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductIds;

// The caller authorizes the user and supplies one bounded product page.
public sealed record ReadFavoriteProductIdsQuery(UserId UserId, IReadOnlyCollection<ProductId> ProductIds)
    : IQuery<IReadOnlyDictionary<ProductId, (Guid Id, DateTime CreatedAtUtc, double? PreferredPortionAmount)>>;
