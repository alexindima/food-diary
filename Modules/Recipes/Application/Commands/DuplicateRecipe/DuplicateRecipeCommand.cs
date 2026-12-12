using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;

public sealed record DuplicateRecipeCommand(
    Guid? UserId,
    Guid RecipeId) : ICommand<Result<RecipeModel>>, IUserRequest, ISerializableReplayableCommand {
    public AtomicOperation? Operation { get; init; }
}
