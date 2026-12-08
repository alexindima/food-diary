namespace FoodDiary.Modules.Recipes.Application.Abstractions.Common;

public interface IRecipeCoverFileReader {
    Task<RecipeCoverFileContent?> ReadAsync(string downloadUrl, string? mimeType, CancellationToken cancellationToken);
}
