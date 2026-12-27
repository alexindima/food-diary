using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecipeCommunity.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Recipes;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.DeleteRecipeComment;

public sealed class DeleteRecipeCommentCommandHandler(
    IRecipeCommentWriteRepository commentRepository,
    IRecipeAccessService recipeAccessService,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<DeleteRecipeCommentCommand, Result> {
    public async Task<Result> Handle(
        DeleteRecipeCommentCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return Result.Failure(userIdResult.Error);
        }

        var recipeId = (RecipeId)command.RecipeId;
        var commentId = (RecipeCommentId)command.CommentId;
        RecipeComment? comment = await commentRepository.GetByIdAsync(commentId, asTracking: true, cancellationToken);

        if (comment is null || comment.RecipeId != recipeId) {
            return Result.Failure(RecipeCommentErrors.NotFound(command.CommentId));
        }

        // Author or recipe owner can delete
        bool isAuthor = comment.UserId == userIdResult.Value;
        if (!isAuthor) {
            RecipeAccessReadItem? recipe = await recipeAccessService.GetAccessibleByIdAsync(
                recipeId, userIdResult.Value, includePublic: false, cancellationToken: cancellationToken);

            if (recipe is null) {
                return Result.Failure(RecipeCommentErrors.NotAuthor);
            }
        }

        await commentRepository.DeleteAsync(comment, cancellationToken);
        return Result.Success();
    }
}
