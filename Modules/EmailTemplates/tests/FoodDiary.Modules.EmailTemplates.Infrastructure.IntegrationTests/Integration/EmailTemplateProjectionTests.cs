using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Domain.Entities;
using FoodDiary.Modules.EmailTemplates.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.EmailTemplates.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class EmailTemplateProjectionTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task EmailTemplatePages_OrderByKeyThenLocaleAndProjectWithoutTrackingAfterSynchronization() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        await using var context = new EmailTemplatesDbContext(new DbContextOptionsBuilder<EmailTemplatesDbContext>()
            .UseNpgsql(database.Database.GetConnectionString()).Options);
        await context.EmailTemplates.ExecuteDeleteAsync();
        EmailTemplate[] templates = [
            EmailTemplate.Create("a", "ru", "A ru", "<p>A ru</p>", "A ru", isActive: true),
            EmailTemplate.Create("c", "en", "C", "<p>C</p>", "C", isActive: true),
            EmailTemplate.Create("b", "en", "B", "<p>B</p>", "B", isActive: true),
            EmailTemplate.Create("a", "en", "A en", "<p>A en</p>", "A en", isActive: true),
            EmailTemplate.Create("d", "en", "D", "<p>D</p>", "D", isActive: true),
        ];
        templates[2].Update("Updated B", "<p>Updated B</p>", "Updated B text", isActive: false);
        context.EmailTemplates.AddRange(templates);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        using var cancellation = new CancellationTokenSource();
        List<CancellationToken> synchronizations = [];
        var synchronized = new EmailTemplateRepository(context.EmailTemplates, token => { synchronizations.Add(token); return Task.CompletedTask; });
        var standalone = new EmailTemplateRepository(context.EmailTemplates);

        IReadOnlyList<EmailTemplateReadModel> first = await standalone.GetPageReadModelsAsync(1, 2, cancellation.Token);
        IReadOnlyList<EmailTemplateReadModel> second = await synchronized.GetPageReadModelsAsync(2, 2, cancellation.Token);
        IReadOnlyList<EmailTemplateReadModel> empty = await synchronized.GetPageReadModelsAsync(4, 2, cancellation.Token);

        Assert.Equal(new[] { "a:en", "a:ru" }, first.Select(item => item.Key + ":" + item.Locale), StringComparer.Ordinal);
        Assert.Equal(new[] { "b", "c" }, second.Select(item => item.Key), StringComparer.Ordinal);
        EmailTemplateReadModel updated = second[0];
        Assert.Multiple(
            () => Assert.Equal(templates[2].Id, updated.Id),
            () => Assert.Equal("en", updated.Locale),
            () => Assert.Equal("Updated B", updated.Subject),
            () => Assert.Equal("<p>Updated B</p>", updated.HtmlBody),
            () => Assert.Equal("Updated B text", updated.TextBody),
            () => Assert.False(updated.IsActive),
            () => Assert.Equal(DateTimeKind.Utc, updated.CreatedOnUtc.Kind),
            () => Assert.NotNull(updated.ModifiedOnUtc),
            () => Assert.Empty(empty),
            () => Assert.Equal(new[] { cancellation.Token, cancellation.Token }, synchronizations),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }
}
