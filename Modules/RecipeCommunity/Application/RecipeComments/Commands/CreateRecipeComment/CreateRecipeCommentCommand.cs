using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Models;

namespace FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.CreateRecipeComment;

public record CreateRecipeCommentCommand(
    Guid? UserId,
    Guid RecipeId,
    string Text) : ICommand<Result<RecipeCommentModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
