namespace FoodDiary.Presentation.Api.Policies;

public interface IPluginImageImporter {
    Task<Guid?> ImportAsync(Guid owner, PluginImageFile file, CancellationToken cancellationToken);
}
