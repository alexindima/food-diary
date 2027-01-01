using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Common;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.RecipeCommunity.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;

namespace FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Queries.GetRecipeComments;

public sealed class GetRecipeCommentsQueryHandler(
    IRecipeCommentReadModelRepository commentRepository,
    IRecipeAccessService recipeAccessService,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetRecipeCommentsQuery, Result<PagedResponse<RecipeCommentModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 6);

    public Task<Result<PagedResponse<RecipeCommentModel>>> Handle(
        GetRecipeCommentsQuery query,
        CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, token => ReadAsync(query, token), cancellationToken);

    private async Task<Result<PagedResponse<RecipeCommentModel>>> ReadAsync(
        GetRecipeCommentsQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<RecipeCommentModel>>(userIdResult);
        }

        int pageSize = PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1);
        int pageNumber = PaginationPolicy.NormalizePage(query.Page);
        var recipeId = (RecipeId)query.RecipeId;
        RecipeAccessReadItem? recipe = await recipeAccessService.GetAccessibleByIdAsync(
            recipeId,
            userIdResult.Value,
            includePublic: true,
            cancellationToken);
        if (recipe is null) {
            return Result.Failure<PagedResponse<RecipeCommentModel>>(RecipeErrors.NotFound(query.RecipeId));
        }

        RecipeCommentId? pinnedCommentId = query.PinnedCommentId is { } id && id != Guid.Empty ? new RecipeCommentId(id) : null;
        PagedResponse<RecipeCommentModel> comments = await GetPagedByRecipeAsync(
            recipeId, userIdResult.Value, pageNumber, pageSize, pinnedCommentId, cancellationToken);

        return Result.Success(comments);
    }

    private async Task<PagedResponse<RecipeCommentModel>> GetPagedByRecipeAsync(
        RecipeId recipeId,
        UserId currentUserId,
        int page,
        int limit,
        RecipeCommentId? pinnedCommentId,
        CancellationToken cancellationToken) {
        (IReadOnlyList<RecipeCommentReadModel> items, int total) = await commentRepository
            .GetPagedReadModelsByRecipeAsync(recipeId, page, limit, pinnedCommentId, cancellationToken);

        IReadOnlyList<RecipeCommentModel> models = [
            .. items
            .Select(comment => new RecipeCommentModel(
                comment.Id,
                comment.RecipeId,
                comment.UserId,
                comment.AuthorFirstName,
                comment.Text,
                comment.CreatedAtUtc,
                comment.ModifiedAtUtc,
                comment.UserId == currentUserId.Value)),
        ];

        int totalPages = (int)Math.Ceiling(total / (double)limit);
        return new PagedResponse<RecipeCommentModel>(models, page, limit, totalPages, total);
    }
}
