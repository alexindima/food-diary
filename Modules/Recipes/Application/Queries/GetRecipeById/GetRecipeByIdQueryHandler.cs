using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Queries.ReadFavoriteRecipeOverview;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;

public sealed class GetRecipeByIdQueryHandler(
    IRecipeOverviewReadService recipeOverviewReadService,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots,
    IRecipePublicationQueue? publicationQueue = null,
    RecipePublicationPreviewReader? previewReader = null,
    ISender? sender = null)
    : IQueryHandler<GetRecipeByIdQuery, Result<RecipeModel>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public async Task<Result<RecipeModel>> Handle(GetRecipeByIdQuery query, CancellationToken cancellationToken) {
        Result<RecipeId> recipeIdResult = RecipeRequiredIdParser.Parse(
            query.RecipeId,
            nameof(query.RecipeId),
            "Recipe id must not be empty.",
            value => new RecipeId(value));
        if (recipeIdResult.IsFailure) {
            return RecipeRequiredIdParser.ToFailure<RecipeModel, RecipeId>(recipeIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<RecipeModel>(userIdResult);
        }

        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadAsync(userIdResult.Value, recipeIdResult.Value, query.IncludePublic, query.IncludeDraft, token), cancellationToken);
    }

    private async Task<Result<RecipeModel>> ReadAsync(UserId userId, RecipeId recipeId, bool includePublic, bool includeDraft, CancellationToken cancellationToken) {
        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> recipesById = await recipeOverviewReadService.GetByIdsWithUsageAsync(
            [recipeId],
            userId,
            includePublic,
            cancellationToken);
        RecipeOverviewReadItem? recipe = recipesById.GetValueOrDefault(recipeId);

        if (recipe is null) {
            return Result.Failure<RecipeModel>(RecipeErrors.NotFound(recipeId.Value));
        }

        RecipeModel model = recipe.ToModel();
        if (model.IsOwnedByCurrentUser && publicationQueue is not null) {
            RecipePublicationState? state = await publicationQueue.GetCurrentAsync(recipeId, cancellationToken);
            // Diary and plan consumers must use the serving revision of the active recipe.
            model = includeDraft
                ? await RecipePublicationDraft.WithOwnerPreviewAsync(model, state, userId, previewReader, cancellationToken)
                : RecipePublicationDraft.WithPublication(model, state, preview: null);
        }
        if (sender is not null) {
            FavoriteRecipeOverviewModel favorites = await sender.Send(
                new ReadFavoriteRecipeOverviewQuery(userId, [recipeId], IncludeSummary: false), cancellationToken);
            model = model.WithFavorite(favorites.Items.SingleOrDefault());
        }
        return Result.Success(model);
    }
}
