using System.Globalization;
using FoodDiary.Modules.Ai.PersistenceModel;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.Ai.Infrastructure;
using FoodDiary.Modules.Ai.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Application;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Ai.Contracts.Queries.GetAiPromptScenarios;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptScenarioTemplates;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptTemplates;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Modules.AiPromptTemplates.Domain.Entities;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure.Persistence;
using FoodDiary.Testing.Assertions;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Queries.IsMealRecognitionReserved;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Infrastructure;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class SharedAiContextIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task PromptRevisionsShareSaveAndRollbackAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!);
        FoodDiaryDbContext shared = provider.GetRequiredService<FoodDiaryDbContext>();
        AiDbContext ai = provider.GetRequiredService<AiDbContext>();
        AiPromptTemplatesDbContext owned = provider.GetRequiredService<AiPromptTemplatesDbContext>();
        IUnitOfWork unitOfWork = provider.GetRequiredService<IUnitOfWork>();
        Assert.Null(provider.GetService<IAiUsageQuery>());
        IAiPromptTemplateWriteRepository templates = provider.GetRequiredService<IAiPromptTemplateWriteRepository>();
        IAiPromptTemplateReadModelRepository templateReads = provider.GetRequiredService<IAiPromptTemplateReadModelRepository>();
        Assert.Same(templates, templateReads);
        var user = User.Create("ai-context@example.com", "hash");
        shared.Users.Add(user);
        AiPromptTemplate prompt = await templates.AddAsync(AiPromptTemplate.Create("vision", "en", "Original"));
        Assert.Multiple(
            () => Assert.Equal(5, ai.Model.GetEntityTypes().Count()),
            () => Assert.NotNull(ai.Model.FindEntityType(typeof(FoodRecognitionJobImage))),
            () => Assert.Null(ai.Model.FindEntityType(typeof(AiPromptTemplate))),
            () => Assert.Equal(2, owned.Model.GetEntityTypes().Count()),
            () => Assert.NotNull(owned.Model.FindEntityType(typeof(AiPromptTemplate))),
            () => Assert.Contains(owned.Model.GetEntityTypes(), entity => entity.ClrType == typeof(AiPromptRevision) && entity.IsOwned()),
            () => Assert.Same(shared.Database.GetDbConnection(), ai.Database.GetDbConnection()),
            () => Assert.Same(shared.Database.GetDbConnection(), owned.Database.GetDbConnection()));
        Assert.Empty(shared.ChangeTracker.Entries<AiUsage>());
        Assert.Empty(shared.ChangeTracker.Entries<AiPromptTemplate>());
        await Assert.ThrowsAsync<InvalidOperationException>(() => shared.SaveChangesAsync());
        await unitOfWork.SaveChangesAsync();
        await using (IDbContextTransaction transaction = await provider.GetRequiredService<SharedPersistenceDbContext>().Database.BeginTransactionAsync()) {
            shared.Users.Add(User.Create("ai-rollback@example.com", "hash"));
            await unitOfWork.SaveChangesAsync();
            AiPromptTemplate? tracked = await provider.GetRequiredService<IAiPromptTemplateWriteRepository>().GetByKeyAsync("vision", "en");
            Assert.NotNull(tracked);
            Assert.Same(transaction.GetDbTransaction(), owned.Database.CurrentTransaction!.GetDbTransaction());
            AiPromptTemplateReadModel original = Assert.Single(await templateReads.GetScenarioTemplatesAsync(CancellationToken.None),
                template => string.Equals(template.Key, "vision", StringComparison.Ordinal));
            Result<AiPromptTemplateReadModel> changed = await provider.GetRequiredService<ISender>()
                .Send(new UpsertAiPromptCommand("vision", "en", "Changed", IsActive: true, ExpectedRevision: original.Revision));
            ResultAssert.Success(changed);
            Assert.Equal(EntityState.Modified, owned.Entry(tracked).State);
            await unitOfWork.SaveChangesAsync();
            Assert.Single(await templateReads.GetRevisionsAsync("vision", "en", CancellationToken.None));
            await transaction.RollbackAsync();
        }
        Assert.Single(await database.Users.ToListAsync());
        Assert.Equal("Original", (await database.AiPromptTemplates.SingleAsync(item => item.Id == prompt.Id)).PromptText);
        Assert.Empty(await database.AiPromptTemplates.AsNoTracking().Where(item => item.Id == prompt.Id).SelectMany(item => item.Revisions).ToListAsync());
        Assert.False(database.Database.HasPendingModelChanges());
    }

    [RequiresDockerFact]
    public async Task PromptScenarios_IncludeLateTemplatesAndExcludeUnrelatedKeysAndLocalesAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        for (int i = 0; i < PaginationPolicy.MaxPageSize; i++) {
            database.AiPromptTemplates.Add(AiPromptTemplate.Create(string.Create(CultureInfo.InvariantCulture, $"archive-{i}"), "en", "Unrelated"));
        }
        database.AiPromptTemplates.AddRange(
            AiPromptTemplate.Create("vision", "en", "English"),
            AiPromptTemplate.Create("vision", "ru", "Disabled", isActive: false),
            AiPromptTemplate.Create("vision", "fr", "Unsupported locale"));
        await database.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!);
        ISender sender = provider.GetRequiredService<ISender>();

        IReadOnlyList<AiPromptTemplateReadModel> firstPage = await sender.Send(new GetAiPromptTemplatesQuery(1, PaginationPolicy.MaxPageSize));
        Assert.Equal(PaginationPolicy.MaxPageSize, firstPage.Count);
        Assert.All(firstPage, row => Assert.StartsWith("archive-", row.Key, StringComparison.Ordinal));

        IReadOnlyList<AiPromptTemplateReadModel> rows = await sender.Send(new GetAiPromptScenarioTemplatesQuery());
        Assert.Equal(["en", "ru"], [.. rows.Select(row => row.Locale)]);
        Assert.All(rows, row => Assert.Equal("vision", row.Key));
        Assert.Empty(provider.GetRequiredService<AiPromptTemplatesDbContext>().ChangeTracker.Entries());

        IReadOnlyList<AiPromptScenarioModel> scenarios = await sender.Send(new GetAiPromptScenariosQuery());
        AiPromptScenarioModel russian = Assert.Single(scenarios, scenario => string.Equals(scenario.Key, "vision", StringComparison.Ordinal) &&
            string.Equals(scenario.Locale, "ru", StringComparison.Ordinal));
        string resolved = await sender.Send(new ResolveAiPromptQuery("vision", "ru-RU"));
        Assert.Multiple(
            () => Assert.Equal("Disabled", russian.Template?.PromptText),
            () => Assert.Equal("english", russian.Source),
            () => Assert.Equal("English", russian.PromptText),
            () => Assert.Equal(russian.PromptText, resolved));
    }

    [RequiresDockerFact]
    public async Task QuotaCommitRemainsIndependentOfSharedRollbackAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("ai-independent@example.com", "hash");
        database.Users.Add(user);
        await database.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(database.Database.GetConnectionString()!);
        FoodDiaryDbContext shared = provider.GetRequiredService<FoodDiaryDbContext>();
        AiDbContext scoped = provider.GetRequiredService<AiDbContext>();
        await using var independent = new AiDbContext(provider.GetRequiredService<DbContextOptions<AiDbContext>>());
        Assert.NotSame(shared.Database.GetDbConnection(), independent.Database.GetDbConnection());
        Assert.Same(shared.Database.GetDbConnection(), scoped.Database.GetDbConnection());
        DateTime now = DateTime.UtcNow;
        var request = new AiQuotaReservationRequest(new string('a', 64), user.Id, new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc), "nutrition", 10, 20, 100, 100, now.AddMinutes(15));
        await using (IDbContextTransaction transaction = await provider.GetRequiredService<SharedPersistenceDbContext>().Database.BeginTransactionAsync()) {
            shared.Users.Add(User.Create("ai-discarded@example.com", "hash"));
            await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
            AiQuotaReservationStatus result = await provider.GetRequiredService<IAiQuotaRepository>().ReserveAsync(request);
            Assert.Equal(AiQuotaReservationStatus.Acquired, result);
            await transaction.RollbackAsync();
        }
        Assert.Single(await database.Users.ToListAsync());
        Assert.Single(await database.AiQuotaReservations.ToListAsync());
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task JobCommitRemainsIndependentOfSharedRollbackAsync(bool resolveBeforeTransaction) {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("ai-job-independent@example.com", "hash");
        var image = ImageAsset.Create(user.Id, "independent-job/image.jpg", "https://example.com/image.jpg");
        image.Confirm();
        database.Users.Add(user);
        database.ImageAssets.Add(image);
        await database.SaveChangesAsync();
        string connectionString = database.Database.GetConnectionString()!;
        await using ServiceProvider provider = CreateProvider(connectionString);
        FoodDiaryDbContext shared = provider.GetRequiredService<FoodDiaryDbContext>();
        IFoodRecognitionJobStore? store = resolveBeforeTransaction ? provider.GetRequiredService<IFoodRecognitionJobStore>() : null;
        DateTime now = DateTime.UtcNow;
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), user.Id.Value, image.Id.Value, image.Url,
            "Independent admission", "Queued", now, now);
        await using (IDbContextTransaction transaction = await provider.GetRequiredService<SharedPersistenceDbContext>().Database.BeginTransactionAsync()) {
            shared.Users.Add(User.Create("ai-job-discarded@example.com", "hash"));
            await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
            store ??= provider.GetRequiredService<IFoodRecognitionJobStore>();
            Assert.Same(store, provider.GetRequiredService<IFoodRecognitionJobReader>());
            Assert.True((await store.CreateAsync(job, CancellationToken.None)).IsSuccess);
            Assert.Same(transaction, provider.GetRequiredService<SharedPersistenceDbContext>().Database.CurrentTransaction);
            await transaction.RollbackAsync();
        }

        Assert.Single(await database.Users.AsNoTracking().ToListAsync());
        await using ServiceProvider readerProvider = CreateProvider(connectionString);
        FoodRecognitionJobModel? persisted = await readerProvider.GetRequiredService<IFoodRecognitionJobReader>()
            .GetAsync(new UserId(user.Id.Value), new FoodRecognitionJobId(job.Id), CancellationToken.None);
        Assert.NotNull(persisted);
        Assert.Multiple(
            () => Assert.Equal(job.Id, persisted.Id),
            () => Assert.Equal("Queued", persisted.Status));
    }

    [RequiresDockerFact]
    public async Task DeletedJob_WaitsForInFlightMealAndCannotBeReassignedAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("recognition-owner@example.com", "hash");
        var other = User.Create("recognition-other@example.com", "hash");
        var image = ImageAsset.Create(owner.Id, "apple.jpg", "https://example.invalid/apple.jpg");
        var otherImage = ImageAsset.Create(other.Id, "orange.jpg", "https://example.invalid/orange.jpg");
        image.Confirm();
        otherImage.Confirm();
        DateTime now = DateTime.UtcNow;
        var meal = Meal.Create(owner.Id, now, comment: "Apple");
        database.AddRange(owner, other, image, otherImage, meal);
        await database.SaveChangesAsync();
        uint version = database.Entry(meal).Property<uint>("xmin").CurrentValue;
        string connection = database.Database.GetConnectionString()!;
        await using ServiceProvider admission = CreateProvider(connection);
        IFoodRecognitionJobStore jobs = admission.GetRequiredService<IFoodRecognitionJobStore>();
        var job = new FoodRecognitionJobModel(Guid.NewGuid(), owner.Id.Value, image.Id.Value, image.Url, "Apple", "Queued", now, now);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;
        Assert.True((await jobs.CreateAsync(job, token)).IsSuccess);
        FoodRecognitionClaim claim = Assert.IsType<FoodRecognitionClaim>(await jobs.ClaimAsync(token));
        Assert.True(await jobs.SaveVisionAsync(claim, new FoodVisionModel([]), token));
        await jobs.CompleteAsync(claim, FoodRecognitionCompletion.WithoutNutrition, token);

        await using ServiceProvider writer = CreateProvider(connection);
        IMealRecognitionTransactionRunner runner = writer.GetRequiredService<IMealRecognitionTransactionRunner>();
        Task<Result<FoodRecognitionJobModel>>? replacement = null;
        await runner.ExecuteSerializedAsync(owner.Id, async ct => {
            await runner.LockOperationAsync(job.Id, ct);
            Assert.True((await jobs.DeleteCompletedAsync(owner.Id, claim.JobId, ct)).IsSuccess);
            replacement = jobs.CreateAsync(job with { Description = "Orange" }, token);
            int pid = ((NpgsqlConnection)writer.GetRequiredService<SharedPersistenceDbContext>().Database.GetDbConnection()).ProcessID;
            while (!replacement.IsCompleted && !await database.Database.SqlQuery<bool>($"""
                       SELECT EXISTS (
                           SELECT 1 FROM pg_stat_activity
                           WHERE wait_event = 'advisory' AND {pid} = ANY(pg_blocking_pids(pid))
                       ) AS "Value"
                       """).SingleAsync(ct)) {
                await Task.Delay(10, ct);
            }
            Assert.False(replacement.IsCompleted);
            await writer.GetRequiredService<IMealRecognitionReceiptRepository>().AddAsync(
                MealRecognitionReceipt.Create(job.Id, owner.Id, job.Id, meal.Id, version, now, now, TimeSpan.FromHours(24)), ct);
            await writer.GetRequiredService<IUnitOfWork>().SaveChangesAsync(ct);
            return true;
        }, token);

        Assert.Equal("Ai.RecognitionConflict", (await replacement!).Error.Code);
        await using ServiceProvider restarted = CreateProvider(connection);
        Assert.True(await restarted.GetRequiredService<ISender>().Send(new IsMealRecognitionReservedQuery(job.Id), token));
        IFoodRecognitionJobStore reopened = restarted.GetRequiredService<IFoodRecognitionJobStore>();
        Assert.Equal("Ai.RecognitionConflict", (await reopened.CreateAsync(job, token)).Error.Code);
        FoodRecognitionJobModel reassigned = job with { UserId = other.Id.Value, ImageAssetId = otherImage.Id.Value, ImageUrl = otherImage.Url };
        Assert.Equal("Ai.RecognitionConflict", (await reopened.CreateAsync(reassigned, token)).Error.Code);
        Assert.Null(await reopened.ClaimAsync(token));
    }

    private static ServiceProvider CreateProvider(string connectionString) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = connectionString,
            ["Database:EnableRetries"] = "false",
        }).Build()).AddOutboxProcessing(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = connectionString,
            ["Database:EnableRetries"] = "false",
        }).Build()).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddAiPromptTemplatesModule();
        services.AddAiPersistence();
        services.AddMealsModule();
        services.AddAiApplication();
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        return services.BuildServiceProvider();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoEvents : IDomainEventPublisher {
        public Task PublishAsync(IDomainEvent domainEvent, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
