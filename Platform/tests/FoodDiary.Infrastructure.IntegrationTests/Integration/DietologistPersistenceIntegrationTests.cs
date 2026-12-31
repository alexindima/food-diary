using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Globalization;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Audit.Infrastructure.Persistence;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.ReadModel.Composition.Dietologist;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Audit.Contracts.Audit.Models;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Audit.PersistenceModel;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;
using FoodDiary.Modules.Dietologist.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DietologistPersistenceIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime UtcNow = new(2026, 7, 25, 12, 0, 0, DateTimeKind.Utc);
    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [RequiresDockerFact]
    public async Task DiaryTasks_KeepClientLinksPrivateAndDetachDeletedMealsAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var author = User.Create("meal-author@example.com", "hash");
        var client = User.Create("meal-client@example.com", "hash");
        client.SetTimeZone("Europe/Moscow");
        var invitation = DietologistInvitation.Create(client.Id, author.Email!, "meal-task", DateTime.UtcNow.AddDays(1),
            new DietologistPermissions(ShareMeals: false, ShareProfile: false));
        invitation.Accept(author.Id);
        var day = DateOnly.FromDateTime(UtcNow);
        var meal = Meal.Create(client.Id, UtcNow, MealType.Lunch, imageUrl: "https://example.com/lunch.jpg");
        var linked = ClientTask.Create(author.Id, client.Id, "Lunch photo", details: null, UtcNow, invitation.Id,
            mealType: MealType.Lunch, mealDate: day, requiresPhoto: true);
        linked.Complete(meal.Id);
        var manual = ClientTask.Create(author.Id, client.Id, "Lunch photo", details: null, UtcNow.AddHours(10), invitation.Id);
        var cancelled = ClientTask.Create(author.Id, client.Id, "Dinner", details: null, UtcNow, invitation.Id,
            mealType: MealType.Dinner, mealDate: day);
        cancelled.Cancel();
        context.AddRange(author, client, invitation, meal, linked, manual, cancelled);
        await context.SaveChangesAsync();

        var reader = new ClientTaskReadService(context);
        Task<IReadOnlyList<ClientTaskReadModel>> ReadDayAsync(DateOnly date) =>
            reader.GetByClientAsync(client.Id, 1, 10, new ClientTaskFilter(DiaryDate: date), CancellationToken.None);
        async Task<ClientTaskReadModel> ReadAsAuthorAsync() =>
            Assert.Single(await reader.GetByDietologistAndClientAsync(author.Id, client.Id, 1, 10), task => task.Id == linked.Id.Value);
        ClientTaskReadModel own = Assert.Single(await ReadDayAsync(day));
        Assert.Equal(meal.Id.Value, own.LinkedMealId);
        Assert.Equal(day, own.LinkedMealDate);
        Assert.True(own.RequiresPhoto);
        Assert.False(own.CanViewMeals);
        Assert.Empty(await ReadDayAsync(day.AddDays(1)));
        ClientTaskReadModel hidden = await ReadAsAuthorAsync();
        Assert.Null(hidden.LinkedMealId);
        Assert.Null(hidden.LinkedMealDate);
        ClientTaskReadModel standalone = Assert.Single(
            await reader.GetByDietologistAndClientAsync(author.Id, client.Id, 1, 10), task => task.Id == manual.Id.Value);
        Assert.Equal(day.AddDays(1), standalone.DueDate);
        Assert.Equal(DateOnly.FromDateTime(standalone.CreatedAtUtc.AddHours(3)), standalone.CreatedDate);
        Assert.Null(standalone.StatusChangedDate);
        Assert.Equal(DateOnly.FromDateTime(hidden.StatusChangedAtUtc!.Value.AddHours(3)), hidden.StatusChangedDate);
        Assert.Null(await reader.FindAsync(author.Id, meal.Id.Value, CancellationToken.None));
        Assert.True((await reader.FindAsync(client.Id, meal.Id.Value, CancellationToken.None))?.HasPhoto);
        invitation.UpdatePermissions(DietologistPermissions.AllEnabled);
        // Still July 25 UTC, now July 26 in the client's diary.
        meal.UpdateDate(UtcNow.AddHours(10));
        await context.SaveChangesAsync();
        ClientTaskReadModel moved = await ReadAsAuthorAsync();
        Assert.Equal(meal.Id.Value, moved.LinkedMealId);
        Assert.Equal(day, moved.MealDate);
        Assert.Equal(day.AddDays(1), moved.LinkedMealDate);
        Assert.Equal(day.AddDays(1), Assert.Single(await ReadDayAsync(day)).LinkedMealDate);
        Assert.Empty(await ReadDayAsync(day.AddDays(1)));

        invitation.UpdatePermissions(new DietologistPermissions(ShareMeals: false));
        await context.SaveChangesAsync();
        ClientTaskReadModel restricted = await ReadAsAuthorAsync();
        Assert.Null(restricted.LinkedMealId);
        Assert.Null(restricted.LinkedMealDate);

        await context.Meals.Where(item => item.Id == meal.Id).ExecuteDeleteAsync();
        ClientTaskReadModel detached = Assert.Single(await ReadDayAsync(day));
        Assert.Null(detached.LinkedMealId);
        Assert.Null(detached.LinkedMealDate);
        Assert.Equal(ClientTaskStatus.Completed, detached.Status);
        invitation.Revoke();
        await context.SaveChangesAsync();
        Assert.Empty(await ReadDayAsync(day));
        Assert.Empty(await reader.GetByDietologistAndClientAsync(author.Id, client.Id, 1, 10));
    }

    [RequiresDockerFact]
    public async Task AuditJournal_FiltersBeforePaginationAndUsesExclusiveEnd() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var actor = Guid.NewGuid();
        var client = Guid.NewGuid();
        DateTime start = UtcNow.Date;
        var expectedId = Guid.NewGuid();
        context.AuditEntries.AddRange(
            new AuditEntry { Id = expectedId, ActorUserId = actor, SubjectClientUserId = client, Action = "test.action", TargetType = "Test", TargetId = "specific", CreatedAtUtc = start },
            new AuditEntry { Id = Guid.NewGuid(), ActorUserId = actor, SubjectClientUserId = client, Action = "test.action", TargetType = "Test", CreatedAtUtc = start.AddHours(1) },
            new AuditEntry { Id = Guid.NewGuid(), ActorUserId = actor, SubjectClientUserId = client, Action = "test.action", TargetType = "Test", CreatedAtUtc = start.AddDays(1) },
            new AuditEntry { Id = Guid.NewGuid(), ActorUserId = Guid.NewGuid(), SubjectClientUserId = client, Action = "test.action", TargetType = "Test", CreatedAtUtc = start });
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new AuditEntryService(context, FixedTime);
        var filter = new AuditEntryFilter(Page: 2, Limit: 1, FromUtc: new DateTimeOffset(start), ToUtc: new DateTimeOffset(start.AddDays(1)),
            ActorUserId: actor, SubjectClientUserId: client, Action: "test.action", TargetType: "Test", TargetId: null);

        AuditEntryPage result = await service.GetPageAsync(filter, CancellationToken.None);

        Assert.Equal(2, result.TotalItems);
        Assert.Equal(expectedId, Assert.Single(result.Items).Id);
        AuditEntryPage targeted = await service.GetPageAsync(filter with { Page = 1, TargetId = "specific" }, CancellationToken.None);
        Assert.Equal(1, targeted.TotalItems);
        Assert.Equal(expectedId, Assert.Single(targeted.Items).Id);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ModuleAudit_ComposesAfterDomainEvents_AndSharesCommitAndRollback() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var dietologist = User.Create($"audit-diet-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"audit-client-{Guid.NewGuid():N}@example.com", "hash");
        database.Users.AddRange(dietologist, client);
        await database.SaveChangesAsync();

        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = database.Database.GetConnectionString(),
                ["Database:EnableRetries"] = "false",
            }).Build();
        var services = new ServiceCollection();
        services.AddSingleton(FixedTime);
        services.AddInfrastructure(configuration).AddOutboxProcessing(configuration).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddDietologistModule().AddDietologistModule();
        services.AddScoped(_ => Substitute.For<IDomainEventPublisher>());
        await using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        DietologistDbContext context = scope.ServiceProvider.GetRequiredService<DietologistDbContext>();
        SharedPersistenceDbContext runtime = scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>();
        IUnitOfWork unitOfWork = scope.ServiceProvider.GetRequiredService<IUnitOfWork>();
        Assert.NotNull(dietologist.Email);
        var invitation = DietologistInvitation.Create(
            client.Id, dietologist.Email, "token-hash", DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        context.DietologistInvitations.Add(invitation);
        await unitOfWork.SaveChangesAsync();

        AuditEntry created = Assert.Single(await database.AuditEntries.AsNoTracking().ToListAsync());
        Assert.Multiple(
            () => Assert.Equal(client.Id.Value, created.ActorUserId),
            () => Assert.Equal(client.Id.Value, created.SubjectClientUserId),
            () => Assert.Equal("dietologist.invitation.created", created.Action),
            () => Assert.Equal(invitation.Id.Value.ToString(), created.TargetId),
            () => Assert.Equal(UtcNow, created.CreatedAtUtc),
            () => Assert.Null(created.Metadata));

        IDomainEventPublisher publisher = scope.ServiceProvider.GetRequiredService<IDomainEventPublisher>();
        publisher.PublishAsync(Arg.Is<IDomainEvent>(domainEvent => domainEvent is DietologistInvitationAcceptedDomainEvent), Arg.Any<CancellationToken>()).Returns(_ => {
            context.Recommendations.Add(Recommendation.Create(dietologist.Id, client.Id, "Created during dispatch"));
            return Task.CompletedTask;
        });

        await using (IDbContextTransaction transaction = await runtime.Database.BeginTransactionAsync()) {
            invitation.Accept(dietologist.Id);
            await unitOfWork.SaveChangesAsync();

            await publisher.Received(1).PublishAsync(
                Arg.Is<IDomainEvent>(domainEvent => domainEvent is DietologistInvitationAcceptedDomainEvent), Arg.Any<CancellationToken>());
            await publisher.Received(1).PublishAsync(
                Arg.Is<IDomainEvent>(domainEvent => domainEvent is RecommendationCreatedDomainEvent), Arg.Any<CancellationToken>());
            AuditEntry[] transactionalAudit = await runtime.AuditEntries.AsNoTracking().ToArrayAsync();
            Assert.Equal(3, transactionalAudit.Length);
            Assert.Contains(transactionalAudit, entry => string.Equals(entry.Action, "dietologist.recommendation.created", StringComparison.Ordinal));
            AuditEntry accepted = Assert.Single(transactionalAudit, entry => string.Equals(entry.Action, "dietologist.invitation.accepted", StringComparison.Ordinal));
            Assert.Multiple(
                () => Assert.Equal(dietologist.Id.Value, accepted.ActorUserId),
                () => Assert.Equal(client.Id.Value, accepted.SubjectClientUserId),
                () => Assert.Equal("""{"status":"Accepted"}""", accepted.Metadata),
                () => Assert.Equal(UtcNow, accepted.CreatedAtUtc));
            Assert.Equal(1, await database.AuditEntries.CountAsync());
            Assert.Empty(await database.Recommendations.ToListAsync());
            await transaction.RollbackAsync();
        }

        Assert.Equal(1, await database.AuditEntries.CountAsync());
        Assert.Empty(await database.Recommendations.ToListAsync());
        Assert.Equal(DietologistInvitationStatus.Pending,
            (await database.DietologistInvitations.AsNoTracking().SingleAsync()).Status);

        await using AsyncServiceScope committedScope = provider.CreateAsyncScope();
        DietologistDbContext committedContext = committedScope.ServiceProvider.GetRequiredService<DietologistDbContext>();
        DietologistInvitation committed = await committedContext.DietologistInvitations.SingleAsync();
        committed.Accept(dietologist.Id);
        await committedScope.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        Assert.Equal(DietologistInvitationStatus.Accepted,
            (await database.DietologistInvitations.AsNoTracking().SingleAsync()).Status);
        Assert.Equal(2, await database.AuditEntries.CountAsync());
        Assert.Single(await database.AuditEntries.Where(entry => entry.Action == "dietologist.invitation.accepted").ToListAsync());
    }

    [RequiresDockerFact]
    public async Task ClientTasks_AfterZoneChangeKeepMealOnAssignedSundayAndManualTaskOnLocalDeadlineAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var author = User.Create($"author-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        client.SetTimeZone("UTC");
        var invitation = DietologistInvitation.Create(client.Id, author.Email!, Guid.NewGuid().ToString("N"),
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(author.Id);
        var monday = new DateTime(2027, 1, 4, 0, 0, 0, DateTimeKind.Utc);
        DateTime deadline = monday.AddMilliseconds(-1);
        var sunday = DateOnly.FromDateTime(deadline);
        var dinner = ClientTask.Create(author.Id, client.Id, "Dinner", details: null, deadline, invitation.Id,
            mealType: MealType.Dinner, mealDate: sunday);
        var manual = ClientTask.Create(author.Id, client.Id, "Weigh in", details: null, deadline, invitation.Id);
        context.AddRange(author, client, invitation, dinner, manual);
        await context.SaveChangesAsync();

        var reader = new ClientTaskReadService(context);
        Task<IReadOnlyList<ClientTaskReadModel>> ReadAsync(ClientTaskFilter filter) =>
            reader.GetByClientAsync(client.Id, 1, 10, filter, CancellationToken.None);
        Assert.Equal(2, (await ReadAsync(new ClientTaskFilter(FromUtc: monday.AddDays(-7), ToUtc: monday))).Count);
        client.SetTimeZone("Europe/Moscow");
        await context.SaveChangesAsync();

        DateTime boundary = monday.AddHours(-3);
        ClientTaskReadModel previous = Assert.Single(await ReadAsync(new ClientTaskFilter(
            FromUtc: boundary.AddDays(-7), ToUtc: boundary)));
        ClientTaskReadModel next = Assert.Single(await ReadAsync(new ClientTaskFilter(
            FromUtc: boundary, ToUtc: boundary.AddDays(7))));
        ClientTaskReadModel diary = Assert.Single(await ReadAsync(new ClientTaskFilter(DiaryDate: sunday)));
        Assert.Multiple(
            () => Assert.Equal(dinner.Id.Value, previous.Id),
            () => Assert.Equal(dinner.Id.Value, diary.Id),
            () => Assert.Equal(deadline, previous.DueAtUtc),
            () => Assert.Equal(manual.Id.Value, next.Id));
        Assert.Equal(2, (await ReadAsync(new ClientTaskFilter(FromUtc: deadline, ToUtc: monday))).Count);
    }

    [RequiresDockerFact]
    public async Task ClientTasks_ApplyOwnershipRelationshipAndDeadlineBeforePaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var author = User.Create($"author-{Guid.NewGuid():N}@example.com", "hash");
        author.UpdatePersonalInfo(firstName: "Alex", lastName: "Fox");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(author, client);
        var previous = DietologistInvitation.Create(client.Id, author.Email!, Guid.NewGuid().ToString("N"),
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        previous.Accept(author.Id);
        var historical = ClientTask.Create(author.Id, client.Id, "Previous", details: null, UtcNow.AddDays(-1), previous.Id);
        previous.Revoke();
        var current = DietologistInvitation.Create(client.Id, author.Email!, Guid.NewGuid().ToString("N"),
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        current.Accept(author.Id);
        var advice = Recommendation.Create(author.Id, client.Id, "Plan ahead", current.Id);
        var first = ClientTask.Create(author.Id, client.Id, "First", details: null, UtcNow, current.Id, advice.Id);
        var next = ClientTask.Create(author.Id, client.Id, "Next", details: null, UtcNow.AddDays(1), current.Id);
        var undated = ClientTask.Create(author.Id, client.Id, "No deadline", details: null, dueAtUtc: null, current.Id);
        var cancelled = ClientTask.Create(author.Id, client.Id, "Cancelled", details: null, UtcNow.AddHours(-1), current.Id);
        cancelled.Cancel();
        var done = ClientTask.Create(author.Id, client.Id, "Done", details: null, UtcNow.AddHours(-2), current.Id);
        done.Complete();
        context.DietologistInvitations.AddRange(previous, current);
        context.Recommendations.Add(advice);
        context.ClientTasks.AddRange(historical, first, next, undated, cancelled, done);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new ClientTaskReadService(context);
        Task<IReadOnlyList<ClientTaskReadModel>> ReadAsync(ClientTaskFilter filter, int limit = 20) =>
            reader.GetByClientAsync(client.Id, 1, limit, filter, CancellationToken.None);
        ClientTaskReadModel hero = Assert.Single(await ReadAsync(new ClientTaskFilter(OpenOnly: true), limit: 1));
        Assert.Equal(first.Id.Value, hero.Id);
        Assert.Equal(advice.Id.Value, hero.RecommendationId);
        Assert.Equal("Alex", hero.DietologistFirstName);
        Assert.Equal("Fox", hero.DietologistLastName);
        Assert.True(hero.CanChangeStatus);
        Assert.Equal([first.Id.Value, next.Id.Value, undated.Id.Value],
            (await ReadAsync(new ClientTaskFilter(OpenOnly: true))).Select(task => task.Id));
        Assert.Equal(first.Id.Value, Assert.Single(await ReadAsync(new ClientTaskFilter(
            FromUtc: UtcNow, ToUtc: UtcNow.AddDays(1)))).Id);
        Assert.Equal(first.Id.Value, Assert.Single(await ReadAsync(new ClientTaskFilter(RecommendationId: advice.Id.Value))).Id);
        Assert.Equal(undated.Id.Value, Assert.Single(await ReadAsync(new ClientTaskFilter(UndatedOnly: true))).Id);
        IReadOnlyList<ClientTaskReadModel> archived = await ReadAsync(new ClientTaskFilter(Archived: true));
        Assert.Equal(2, archived.Count);
        Assert.All(archived, row => Assert.False(row.CanChangeStatus));
        Assert.Contains(archived, row => row.Id == historical.Id.Value);
        Assert.Contains(archived, row => row.Id == cancelled.Id.Value);
        Assert.Empty(await ReadAsync(new ClientTaskFilter(TaskId: historical.Id.Value, Archived: false)));
        Assert.Equal(historical.Id.Value, Assert.Single(await ReadAsync(new ClientTaskFilter(TaskId: historical.Id.Value))).Id);
        Assert.Empty(await reader.GetByClientAsync(author.Id, 1, 1, new ClientTaskFilter(TaskId: first.Id.Value), CancellationToken.None));
        Assert.DoesNotContain(await reader.GetByDietologistAndClientAsync(author.Id, client.Id, 1, 20),
            row => row.Id == historical.Id.Value);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task RecommendationRepositories_AddAndQueryEveryShape() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var dietologist = User.Create($"diet-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(dietologist, client);
        await context.SaveChangesAsync();

        var recommendation = Recommendation.Create(dietologist.Id, client.Id, "Recommendation");
        context.Recommendations.Add(recommendation);
        await context.SaveChangesAsync();

        var commentRepository = new RecommendationCommentRepository(context.RecommendationComments);
        RecommendationComment comment = await commentRepository.AddAsync(
            RecommendationComment.Create(recommendation.Id, client.Id, "Comment"));
        var taskRepository = new ClientTaskRepository(context.ClientTasks);
        var invitation = DietologistInvitation.Create(client.Id, dietologist.Email!, Guid.NewGuid().ToString("N"),
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(dietologist.Id);
        context.DietologistInvitations.Add(invitation);
        ClientTask task = await taskRepository.AddAsync(
            ClientTask.Create(dietologist.Id, client.Id, "Task", "Details", UtcNow.AddHours(1), invitation.Id));
        var templateRepository = new RecommendationTemplateRepository(context.RecommendationTemplates);
        RecommendationTemplate template = await templateRepository.AddAsync(
            RecommendationTemplate.Create(dietologist.Id, "Template", "Text"));
        await context.SaveChangesAsync();

        await using var dispatchContext = new DietologistDbContext(new DbContextOptionsBuilder<DietologistDbContext>()
            .UseNpgsql(context.Database.GetDbConnection()).Options);
        var dispatchRepository = new RecommendationBulkDispatchRepository(dispatchContext);
        RecommendationBulkDispatch dispatch = await dispatchRepository.AddAsync(
            RecommendationBulkDispatch.Create(dietologist.Id, client.Id, recommendation.Id, "key"));
        await dispatchContext.SaveChangesAsync();

        Assert.NotNull(await taskRepository.GetByIdAsync(task.Id));
        Assert.NotNull(await taskRepository.GetByIdAsync(task.Id, asTracking: true));
        var taskReader = new ClientTaskReadService(context);
        Assert.Single(await taskReader.GetByClientAsync(client.Id, page: 1, limit: 100));
        Assert.Single(await taskReader.GetByDietologistAndClientAsync(dietologist.Id, client.Id, page: 1, limit: 100));
        Assert.Single(await taskRepository.GetDueForReminderAsync(UtcNow, UtcNow.AddHours(2), 10));
        Assert.Single(await new RecommendationCommentReadService(context).GetByRecommendationAsync(recommendation.Id));
        Assert.NotNull(await templateRepository.GetByIdAsync(template.Id));
        Assert.NotNull(await templateRepository.GetByIdAsync(template.Id, asTracking: true));
        Assert.Single(await templateRepository.SearchAsync(dietologist.Id, search: null, includeArchived: false, page: 1, limit: 100));
        Assert.Single(await templateRepository.SearchAsync(dietologist.Id, search: "plate", includeArchived: true, page: 1, limit: 100));
        Assert.Single(await dispatchRepository.GetExistingAsync(dietologist.Id, "key", [client.Id]));
    }

    [RequiresDockerFact]
    public async Task AttentionSignalMetricsReadService_BatchesMultipleClientsAgainstPostgres() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var first = User.Create($"attention-first-{Guid.NewGuid():N}@example.com", "hash");
        var second = User.Create($"attention-second-{Guid.NewGuid():N}@example.com", "hash");
        var firstMeal = Meal.Create(first.Id, UtcNow.AddDays(-2));
        var secondMeal = Meal.Create(second.Id, UtcNow.AddDays(-1));
        var firstWeight = WeightEntry.Create(first.Id, UtcNow.AddDays(-3), 90);
        var secondWeight = WeightEntry.Create(second.Id, UtcNow.AddDays(-2), 75);
        context.AddRange(first, second, firstMeal, secondMeal, firstWeight, secondWeight);
        await context.SaveChangesAsync();
        var service = new AttentionSignalMetricsReadService(context);

        IReadOnlyList<AttentionSignalMetricsReadModel> result = await service.GetAsync(
            [new(first.Id, Diary: true, Calories: true, Weight: true), new(second.Id, Diary: true, Calories: true, Weight: true)], UtcNow, 7);

        Assert.Multiple(
            () => Assert.Equal(2, result.Count),
            () => Assert.Contains(result, item =>
                item.ClientUserId == first.Id.Value &&
                item.LastMealAtUtc == firstMeal.Date &&
                item.WeightPoints.Single().WeightKg == firstWeight.WeightKg),
            () => Assert.Contains(result, item =>
                item.ClientUserId == second.Id.Value &&
                item.LastMealAtUtc == secondMeal.Date &&
                item.WeightPoints.Single().WeightKg == secondWeight.WeightKg));
    }

    [RequiresDockerFact]
    public async Task AttentionMetrics_PreserveMissingAndAllTimeLastMealsAgainstPostgresAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var noMeals = User.Create("new-client-metrics@example.test", "hash");
        var oldMeals = User.Create("old-meal-metrics@example.test", "hash");
        var unrelated = User.Create("unrelated-metrics@example.test", "hash");
        var oldMeal = Meal.Create(oldMeals.Id, UtcNow.AddDays(-30));
        context.AddRange(noMeals, oldMeals, unrelated, oldMeal, Meal.Create(unrelated.Id, UtcNow.AddDays(-1)));
        await context.SaveChangesAsync();

        var service = new AttentionSignalMetricsReadService(context);
        IReadOnlyList<AttentionSignalMetricsReadModel> result = await service.GetAsync(
            [new(noMeals.Id, Diary: true, Calories: true, Weight: true), new(oldMeals.Id, Diary: true, Calories: true, Weight: true)], UtcNow, 7);

        Assert.Equal(2, result.Count);
        AttentionSignalMetricsReadModel empty = Assert.Single(result, item => item.ClientUserId == noMeals.Id.Value);
        AttentionSignalMetricsReadModel old = Assert.Single(result, item => item.ClientUserId == oldMeals.Id.Value);
        Assert.Null(empty.LastMealAtUtc);
        Assert.Equal(oldMeal.Date, old.LastMealAtUtc);
        Assert.All(result, item => Assert.Empty(item.DailyCalories));
    }

    [RequiresDockerFact]
    public async Task AuditEntryService_AddsFiltersAndProjectsEntries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var service = new AuditEntryService(context, FixedTime);
        var actor = UserId.New();
        var subject = Guid.NewGuid();

        await service.AddAsync(actor, subject, "action", "Target", "id", """{"value":1}""");
        await service.AddAsync(
            actor,
            subjectClientUserId: null,
            action: "other",
            targetType: "Target",
            targetId: null,
            metadata: null);
        await context.SaveChangesAsync();

        Assert.Equal(2, (await service.GetRecentAsync(subjectClientUserId: null, limit: 10)).Count);
        AuditEntryReadModel filtered = Assert.Single(await service.GetRecentAsync(subject, 10));
        Assert.Multiple(
            () => Assert.Equal(actor.Value, filtered.ActorUserId),
            () => Assert.Equal(subject, filtered.SubjectClientUserId),
            () => Assert.Equal("action", filtered.Action),
            () => Assert.Equal("Target", filtered.TargetType),
            () => Assert.Equal("id", filtered.TargetId),
            () => Assert.Equal("""{"value":1}""", filtered.Metadata),
            () => Assert.Equal(UtcNow, filtered.CreatedAtUtc));
    }

    [RequiresDockerFact]
    public async Task AuditEntryService_LatestTargetsIgnoresJournalWindowAndForeignEntriesAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var actor = Guid.NewGuid();
        var subject = Guid.NewGuid();
        var keptId = Guid.NewGuid();
        var updatedId = Guid.NewGuid();
        var tieLowerId = Guid.Parse("00000000-0000-0000-0000-000000000001");
        var tieHigherId = Guid.Parse("00000000-0000-0000-0000-000000000002");
        context.AuditEntries.AddRange(
            Entry(keptId, actor, "AttentionSignal", "kept", UtcNow, "acknowledged"),
            Entry(Guid.NewGuid(), actor, "AttentionSignal", "updated", UtcNow.AddMinutes(-2), "old"),
            Entry(updatedId, actor, "AttentionSignal", "updated", UtcNow.AddMinutes(-1), "new"),
            Entry(tieLowerId, actor, "AttentionSignal", "tie", UtcNow, "lower-id"),
            Entry(tieHigherId, actor, "AttentionSignal", "tie", UtcNow, "higher-id"),
            Entry(Guid.NewGuid(), Guid.NewGuid(), "AttentionSignal", "kept", UtcNow.AddMinutes(10), "foreign-actor"),
            Entry(Guid.NewGuid(), actor, "OtherTarget", "kept", UtcNow.AddMinutes(10), "foreign-type"));
        context.AuditEntries.AddRange(Enumerable.Range(0, 501).Select(index =>
            Entry(Guid.NewGuid(), actor, "AttentionSignal", string.Create(CultureInfo.InvariantCulture, $"unrelated-{index}"), UtcNow.AddMinutes(20).AddTicks(index), "noise")));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new AuditEntryService(context, FixedTime);

        IReadOnlyList<AuditEntryReadModel> latest = await service.GetLatestForTargetsAsync(
            actor, "AttentionSignal", ["kept", "updated", "tie", "missing", "kept"]);

        Assert.Equal(
            new[] { keptId, updatedId, tieHigherId }.Order(),
            latest.Select(entry => entry.Id).Order());
        Assert.All(latest, entry => {
            Assert.Equal(actor, entry.ActorUserId);
            Assert.Equal("AttentionSignal", entry.TargetType);
            Assert.Equal(subject, entry.SubjectClientUserId);
        });
        Assert.Equal("new", Assert.Single(latest, entry => string.Equals(entry.TargetId, "updated", StringComparison.Ordinal)).Metadata);
        Assert.Equal("higher-id", Assert.Single(latest, entry => string.Equals(entry.TargetId, "tie", StringComparison.Ordinal)).Metadata);
        IReadOnlyList<AuditEntryReadModel> journalWindow = await service.GetRecentAsync(subjectClientUserId: null, limit: 500);
        Assert.DoesNotContain(journalWindow, entry => entry.Id == keptId);
        Assert.Empty(await service.GetLatestForTargetsAsync(actor, "AttentionSignal", []));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetLatestForTargetsAsync(
            actor, "AttentionSignal", ["kept"], new CancellationToken(canceled: true)));

        AuditEntry Entry(Guid id, Guid entryActor, string targetType, string targetId, DateTime createdAtUtc, string metadata) => new() {
            Id = id,
            ActorUserId = entryActor,
            SubjectClientUserId = subject,
            Action = "attention.state",
            TargetType = targetType,
            TargetId = targetId,
            Metadata = metadata,
            CreatedAtUtc = createdAtUtc,
        };
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(UtcNow, TimeSpan.Zero);
    }
}
