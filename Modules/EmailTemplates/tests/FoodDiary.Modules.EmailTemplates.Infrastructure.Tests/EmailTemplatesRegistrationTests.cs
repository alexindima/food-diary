using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;
using FoodDiary.Modules.EmailTemplates.Domain.Entities;
using FoodDiary.Modules.EmailTemplates.Infrastructure.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.EmailTemplates.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class EmailTemplatesRegistrationTests {
    [Fact]
    public void AddEmailTemplatesPersistence_TemplateProviderRemainsSingletonAcrossScopes() {
        var services = new ServiceCollection();
        services.AddScoped(_ => Substitute.For<IModuleTransactionCoordinator>());
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(Guid.NewGuid().ToString("N")));
        services.AddEmailTemplatesPersistence();
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        using IServiceScope first = provider.CreateScope();
        using IServiceScope second = provider.CreateScope();
        IEmailTemplateProvider templates = provider.GetRequiredService<IEmailTemplateProvider>();

        Assert.Multiple(
            () => Assert.IsType<EmailTemplateProvider>(templates),
            () => Assert.Same(templates, first.ServiceProvider.GetRequiredService<IEmailTemplateProvider>()),
            () => Assert.Same(templates, second.ServiceProvider.GetRequiredService<IEmailTemplateProvider>()),
            () => Assert.Same(typeof(EmailTemplatesModuleRegistration).Assembly, templates.GetType().Assembly));
    }

    [Fact]
    public async Task RegisteredTemplateProvider_ReusesCachedTemplateAcrossDatabaseScopes() {
        string databaseName = Guid.NewGuid().ToString("N");
        var services = new ServiceCollection();
        services.AddScoped(_ => Substitute.For<IModuleTransactionCoordinator>());
        services.AddScoped<IModuleContextFactory>(provider => provider.GetRequiredService<FoodDiaryDbContext>());
        services.AddDbContext<FoodDiaryDbContext>(options => options.UseInMemoryDatabase(databaseName));
        services.AddEmailTemplatesModule();
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using (AsyncServiceScope seedScope = provider.CreateAsyncScope()) {
            EmailTemplatesDbContext context = seedScope.ServiceProvider.GetRequiredService<EmailTemplatesDbContext>();
            context.EmailTemplates.Add(EmailTemplate.Create("verify_email", "en", "Original", "<p>original</p>", "original", isActive: true));
            await context.SaveChangesAsync();
        }

        await using AsyncServiceScope firstScope = provider.CreateAsyncScope();
        EmailTemplateContent? first = await firstScope.ServiceProvider.GetRequiredService<ISender>()
            .Send(new ResolveEmailTemplateQuery("verify_email", "en"), CancellationToken.None);
        Assert.NotNull(first);
        Assert.Equal("Original", first.Subject);
        await using (AsyncServiceScope updateScope = provider.CreateAsyncScope()) {
            EmailTemplatesDbContext context = updateScope.ServiceProvider.GetRequiredService<EmailTemplatesDbContext>();
            EmailTemplate stored = await context.EmailTemplates.SingleAsync();
            stored.Update("Changed", "<p>changed</p>", "changed", isActive: true);
            await context.SaveChangesAsync();
        }

        await using AsyncServiceScope nextScope = provider.CreateAsyncScope();
        EmailTemplateContent? cached = await nextScope.ServiceProvider.GetRequiredService<ISender>()
            .Send(new ResolveEmailTemplateQuery(" VERIFY_EMAIL ", "en-US"), CancellationToken.None);
        Assert.Same(first, cached);
    }
}
