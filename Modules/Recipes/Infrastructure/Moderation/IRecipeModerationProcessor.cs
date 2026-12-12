namespace FoodDiary.Modules.Recipes.Infrastructure.Moderation;

public interface IRecipeModerationProcessor {
    RecipeModerationProcessingState ProcessingState { get; }
    Task<bool> ProcessNextAsync(bool observation, CancellationToken cancellationToken);
}
