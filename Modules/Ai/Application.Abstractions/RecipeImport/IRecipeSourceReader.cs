using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;

public interface IRecipeSourceReader {
    Task<Result<RecipeSource>> ReadAsync(string sourceUrl, CancellationToken cancellationToken);
}
