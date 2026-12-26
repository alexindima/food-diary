using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.AiPromptTemplates.Infrastructure.Persistence;

internal sealed class AiPromptProvider(
    IMemoryCache cache,
    IServiceScopeFactory scopeFactory) : IAiPromptProvider {
    private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(5);

    public async Task<string> GetPromptAsync(string key, string? language, CancellationToken cancellationToken = default) {
        string locale = LanguageCode.FromPreferred(language).Value;
        string cacheKey = $"ai-prompt:{key}:{locale}";
        if (cache.TryGetValue(cacheKey, out string? cached) && cached is not null) {
            return cached;
        }

        string? promptText;
        using (IServiceScope scope = scopeFactory.CreateScope()) {
            AiPromptTemplatesDbContext context = scope.ServiceProvider.GetRequiredService<AiPromptTemplatesDbContext>();
            promptText = await context.AiPromptTemplates
                .AsNoTracking()
                .Where(t => t.Key == key && t.IsActive && (t.Locale == locale || t.Locale == "en"))
                .OrderByDescending(t => t.Locale == locale)
                .Select(t => t.PromptText)
                .FirstOrDefaultAsync(cancellationToken);
        }

        string result = promptText ?? AiPromptCatalog.GetDefault(key) ?? key;
        cache.Set(cacheKey, result, CacheDuration);
        return result;
    }
}
