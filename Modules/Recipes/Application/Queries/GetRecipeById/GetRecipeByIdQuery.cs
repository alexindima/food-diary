using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;

public record GetRecipeByIdQuery(
    Guid? UserId,
    Guid RecipeId,
    bool IncludePublic,
    bool IncludeDraft = true) : IQuery<Result<RecipeModel>>, IUserRequest;
