namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IAssistantClient {
    string AssistantModel { get; }
    Task<AssistantProviderResponse> CountAssistantAsync(AssistantProviderRequest request, CancellationToken cancellationToken);
    Task<AssistantProviderResponse> SendAssistantAsync(AssistantProviderRequest request, CancellationToken cancellationToken);
}
