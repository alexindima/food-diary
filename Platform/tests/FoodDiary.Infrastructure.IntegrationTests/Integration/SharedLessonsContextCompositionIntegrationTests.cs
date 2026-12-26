using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Modules.Lessons.Infrastructure;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Lessons.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;

using FoodDiary.Modules.Lessons.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class SharedLessonsContextCompositionIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [Fact]
    public void ModelContainsOnlyLessonsOwnedEntities() {
        using var context = new LessonsDbContext(new DbContextOptionsBuilder<LessonsDbContext>()
            .UseNpgsql("Host=localhost;Database=model_only").Options);
        Type[] expected = [typeof(LessonCategoryDefinition), typeof(NutritionLesson), typeof(UserLessonProgress)];
        Assert.Equal(expected.OrderBy(type => type.Name, StringComparer.Ordinal),
            context.Model.GetEntityTypes().Select(entity => entity.ClrType).OrderBy(type => type.Name, StringComparer.Ordinal));
        IEntityType? category = context.Model.FindEntityType(typeof(LessonCategoryDefinition));
        Assert.NotNull(category);
        Assert.Multiple(
            () => Assert.Equal("LessonCategoryDefinitions", category.GetTableName()),
            () => Assert.Equal(
                [nameof(LessonCategoryDefinition.Locale), nameof(LessonCategoryDefinition.Category)],
                category.FindPrimaryKey()!.Properties.Select(property => property.Name),
                StringComparer.Ordinal),
            () => Assert.Equal("NutritionLessons", context.Model.FindEntityType(typeof(NutritionLesson))!.GetTableName()),
            () => Assert.Equal("UserLessonProgress", context.Model.FindEntityType(typeof(UserLessonProgress))!.GetTableName()));
    }

    [RequiresDockerFact]
    public async Task PageBoundaries_KeepEqualRankLessonsInIdentityOrderAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        INutritionLessonRepository repository = provider.GetRequiredService<INutritionLessonRepository>();
        NutritionLesson[] lessons = [.. Enumerable.Range(0, 7).Select(_ =>
            NutritionLesson.Create("Equal rank", "Content", summary: null, "en",
                LessonCategory.NutritionBasics, LessonDifficulty.Beginner, estimatedReadMinutes: 2))];
        foreach (NutritionLesson lesson in lessons.OrderByDescending(item => item.Id.Value)) {
            lesson.SetPublication(isPublished: true);
            await repository.AddAsync(lesson);
        }
        await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        Guid[] expected = [.. lessons.Select(lesson => lesson.Id.Value).Order()];
        foreach (LessonSortOption order in Enum.GetValues<LessonSortOption>()) {
            var actual = new List<Guid>();
            for (int offset = 0; offset < expected.Length; offset += 3) {
                LessonSummaryPageReadModel page = await repository.GetSummaryPageByLocaleAsync("en",
                    category: null, difficulty: null, search: "Equal rank", order, offset, take: 3);
                actual.AddRange(page.Items.Select(row => row.Id));
            }
            Assert.Equal(expected, actual);
        }
    }

    [RequiresDockerFact]
    public async Task SharedSavePreservesPublicationProgressAndCascadeAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        LessonsDbContext lessons = provider.GetRequiredService<LessonsDbContext>();
        INutritionLessonRepository repository = provider.GetRequiredService<INutritionLessonRepository>();
        IUnitOfWork unitOfWork = provider.GetRequiredService<IUnitOfWork>();
        var user = User.Create($"lessons-context-{Guid.NewGuid():N}@example.com", "hash");
        var lesson = NutritionLesson.Create("Draft", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, estimatedReadMinutes: 1);
        lesson.SetPublication(isPublished: false);
        central.Users.Add(user);
        await repository.AddAsync(lesson);
        await repository.AddProgressAsync(UserLessonProgress.Create(user.Id, lesson.Id, DateTime.UtcNow));
        Assert.Same(central.Database.GetDbConnection(), lessons.Database.GetDbConnection());
        Assert.Empty(central.ChangeTracker.Entries<NutritionLesson>());
        Assert.Empty(central.ChangeTracker.Entries<UserLessonProgress>());
        await unitOfWork.SaveChangesAsync();
        lessons.ChangeTracker.Clear();
        Assert.Empty(await repository.GetByLocaleAsync("en"));
        Assert.Equal(1, Assert.Single(await repository.GetAdminReadModelsAsync(page: 1, limit: 10)).CompletedCount);
        NutritionLesson? tracked = await repository.GetByIdTrackingAsync(lesson.Id);
        Assert.NotNull(tracked);
        UserLessonProgress persistedProgress = await lessons.UserLessonProgress.Include(progress => progress.Lesson)
            .SingleAsync(progress => progress.UserId == user.Id);
        Assert.Equal(lesson.Id, persistedProgress.LessonId);
        Assert.Same(tracked, persistedProgress.Lesson);
        tracked.SetPublication(isPublished: true);
        await unitOfWork.SaveChangesAsync();
        Assert.Single(await repository.GetByLocaleAsync("en"));
        Assert.Empty(await repository.GetByLocaleAsync("ru"));
        Assert.Equal(1, await repository.CountReadLessonsByLocaleAsync(user.Id, "en"));
        central.Users.Remove(user);
        await unitOfWork.SaveChangesAsync();
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.False(await read.UserLessonProgress.AnyAsync(item => item.UserId == user.Id));
        Assert.True(await read.NutritionLessons.AnyAsync(item => item.Id == lesson.Id));
    }

    [RequiresDockerFact]
    public async Task CompletionCountsIncludeUnpublishedLessonsAndOnlyRequestedIdsAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        INutritionLessonRepository repository = provider.GetRequiredService<INutritionLessonRepository>();
        IUnitOfWork unitOfWork = provider.GetRequiredService<IUnitOfWork>();
        var firstUser = User.Create($"lesson-count-first-{Guid.NewGuid():N}@example.test", "hash");
        var secondUser = User.Create($"lesson-count-second-{Guid.NewGuid():N}@example.test", "hash");
        var draft = NutritionLesson.Create("Draft with reads", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, estimatedReadMinutes: 1);
        var other = NutritionLesson.Create("Other lesson", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, estimatedReadMinutes: 1);
        draft.SetPublication(isPublished: false);
        central.Users.AddRange(firstUser, secondUser);
        await repository.AddRangeAsync([draft, other]);
        await repository.AddProgressAsync(UserLessonProgress.Create(firstUser.Id, draft.Id, DateTime.UtcNow));
        await repository.AddProgressAsync(UserLessonProgress.Create(secondUser.Id, draft.Id, DateTime.UtcNow));
        await repository.AddProgressAsync(UserLessonProgress.Create(firstUser.Id, other.Id, DateTime.UtcNow));
        await unitOfWork.SaveChangesAsync();

        IReadOnlyDictionary<NutritionLessonId, int> selected = await repository.GetCompletionCountsAsync([draft.Id, draft.Id]);
        Assert.Equal(2, Assert.Single(selected).Value);
        Assert.Equal(draft.Id, Assert.Single(selected).Key);
        IReadOnlyDictionary<NutritionLessonId, int> both = await repository.GetCompletionCountsAsync(
            [draft.Id, other.Id, NutritionLessonId.New()]);
        Assert.Multiple(
            () => Assert.Equal(2, both.Count),
            () => Assert.Equal(2, both[draft.Id]),
            () => Assert.Equal(1, both[other.Id]));
        Assert.Empty(await repository.GetCompletionCountsAsync([]));
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            repository.GetCompletionCountsAsync([draft.Id], cancellation.Token));
    }

    [RequiresDockerFact]
    public async Task InvalidProgressOwnerRollsBackCentralUserAndLessonAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        var user = User.Create($"lessons-rollback-{Guid.NewGuid():N}@example.com", "hash");
        var lesson = NutritionLesson.Create("Lesson", "Content", summary: null, "en",
            LessonCategory.NutritionBasics, LessonDifficulty.Beginner, estimatedReadMinutes: 1);
        central.Users.Add(user);
        INutritionLessonRepository repository = provider.GetRequiredService<INutritionLessonRepository>();
        await repository.AddAsync(lesson);
        await repository.AddProgressAsync(UserLessonProgress.Create(UserId.New(), lesson.Id, DateTime.UtcNow));
        await Assert.ThrowsAsync<DbUpdateException>(() => provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync());
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.False(await read.Users.AnyAsync(item => item.Id == user.Id));
        Assert.False(await read.NutritionLessons.AnyAsync(item => item.Id == lesson.Id));
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().Build()).AddOutboxProcessing(new ConfigurationBuilder().Build()).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        services.AddLessonsModule();
        return services.BuildServiceProvider();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoEvents : IDomainEventPublisher {
        public Task PublishAsync(IDomainEvent domainEvent, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
