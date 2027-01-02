using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecipeCommunity.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Application.Abstractions.Models;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Recipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.RecipeCommunity.Infrastructure.Persistence.RecipeComments;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserRelatedConsumerIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task CommentPage_BatchesOnlyPageAuthorsAndDoesNotRefillMissingAuthors() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("comment-page@example.com", "hash");
        var other = User.Create("comment-other@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Recipe", servings: 1);
        context.Users.AddRange(user, other);
        context.Recipes.Add(recipe);
        RecipeComment[] comments = [.. Enumerable.Range(0, 5).Select(index => RecipeComment.Create(
            index == 2 ? other.Id : user.Id, recipe.Id, FormattableString.Invariant($"Comment {index}")))];
        context.RecipeComments.AddRange(comments);
        await context.SaveChangesAsync();
        DateTime now = DateTime.UtcNow;
        for (int index = 0; index < comments.Length; index++) {
            RecipeCommentId id = comments[index].Id;
            DateTime created = now.AddMinutes(-index);
            await context.RecipeComments.Where(comment => comment.Id == id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(comment => comment.CreatedOnUtc, created));
        }
        context.ChangeTracker.Clear();
        IUserCommentAuthorReadService users = Substitute.For<IUserCommentAuthorReadService>();
        users.GetAuthorsAsync(Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyDictionary<UserId, UserCommentAuthorModel>>(
                new Dictionary<UserId, UserCommentAuthorModel> { [user.Id] = new("Name") }));
        var repository = new RecipeCommentRepository(context.RecipeComments, users);
        (IReadOnlyList<RecipeCommentReadModel> items, int total) = await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 2, 2);

        RecipeCommentReadModel item = Assert.Single(items);
        Assert.Multiple(
            () => Assert.Equal(5, total),
            () => Assert.Equal("Comment 3", item.Text),
            () => Assert.Equal("Name", item.AuthorFirstName));
        await users.Received(1).GetAuthorsAsync(Arg.Is<IReadOnlyCollection<UserId>>(
            ids => ids.Count == 2 && ids.Contains(user.Id) && ids.Contains(other.Id)), Arg.Any<CancellationToken>());
        Assert.Empty(context.ChangeTracker.Entries());
        users.ClearReceivedCalls();
        Assert.Empty((await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 10, 2)).Items);
        Assert.Empty(users.ReceivedCalls());
    }

    [RequiresDockerFact]
    public async Task CommentPage_PinsAnOlderCommentOnceBeforePagingAndRejectsTargetsOutsideTheRecipe() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("comment-pin@example.test", "hash");
        var recipe = Recipe.Create(user.Id, "Recipe", servings: 1);
        var other = Recipe.Create(user.Id, "Other", servings: 1);
        context.Users.Add(user);
        context.Recipes.AddRange(recipe, other);
        var unrelated = RecipeComment.Create(user.Id, other.Id, "Unrelated");
        context.RecipeComments.Add(unrelated);
        context.RecipeComments.AddRange(Enumerable.Range(1, 23).Select(i =>
            RecipeComment.Create(user.Id, recipe.Id, FormattableString.Invariant($"Comment {i}"))));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new RecipeCommentRepository(context.RecipeComments, new UserRelatedDataReadService(context.Users));
        (IReadOnlyList<RecipeCommentReadModel> original, _) = await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 1, 30);
        var target = new RecipeCommentId(original[^1].Id);

        (IReadOnlyList<RecipeCommentReadModel> first, int total) = await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 1, 20, target);
        (IReadOnlyList<RecipeCommentReadModel> second, _) = await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 2, 20, target);
        (IReadOnlyList<RecipeCommentReadModel> missing, _) = await repository.GetPagedReadModelsByRecipeAsync(recipe.Id, 1, 20, unrelated.Id);

        Assert.Multiple(
            () => Assert.Equal(23, total),
            () => Assert.Equal(target.Value, first[0].Id),
            () => Assert.Equal(original.SkipLast(1), first.Skip(1).Concat(second)),
            () => Assert.Equal(original.Take(20), missing),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task FastingActive_BatchesDistinctUsersAndKeepsOrderingPlanAndMissingUserSemantics() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("fasting-batch@example.com", "hash");
        var other = User.Create("fasting-other@example.com", "hash");
        DateTime now = DateTime.UtcNow;
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, now.AddDays(-3), "Plan");
        var otherPlan = FastingPlan.CreateIntermittent(other.Id, FastingProtocol.Fast16Eat8, 16, 8, now.AddDays(-3), "Other");
        context.Users.AddRange(user, other);
        context.FastingPlans.AddRange(plan, otherPlan);
        var first = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, now.AddHours(-4), 1, 16);
        var second = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, now.AddHours(-2), 2, 16);
        var missing = FastingOccurrence.Create(otherPlan.Id, other.Id, FastingOccurrenceKind.FastingWindow, now.AddHours(-3), 3, 16);
        context.FastingOccurrences.AddRange(second, missing, first);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        IUserFastingReminderReadService users = Substitute.For<IUserFastingReminderReadService>();
        users.GetReminderSettingsAsync(Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyDictionary<UserId, UserFastingReminderModel>>(
                new Dictionary<UserId, UserFastingReminderModel> { [user.Id] = new(6, 10) }));

        var repository = new FastingOccurrenceRepository(context.FastingOccurrences, users);
        IReadOnlyList<FastingActiveOccurrenceModel> rows = (await repository.GetNotificationPageAsync(
            now.AddHours(5), after: null, 256, CancellationToken.None)).Candidates;

        Assert.Equal(new[] { first.Id, second.Id }, rows.Select(row => row.Occurrence.Id));
        Assert.All(rows, row => {
            Assert.Equal("Plan", row.Occurrence.Plan.Title);
            Assert.Equal(6, row.ReminderHours);
            Assert.Equal(10, row.FollowUpReminderHours);
        });
        await users.Received(1).GetReminderSettingsAsync(Arg.Is<IReadOnlyCollection<UserId>>(
            ids => ids.Count == 2 && ids.Contains(user.Id) && ids.Contains(other.Id)), Arg.Any<CancellationToken>());
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task FastingNotifications_UseThePersistedPhaseAndDoNotRestartAfter24Hours() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("fasting-window@example.com", "hash");
        var eatingUser = User.Create("fasting-meals@example.com", "hash");
        var start = new DateTime(2030, 1, 5, 9, 0, 0, DateTimeKind.Utc);
        foreach (User account in new[] { user, eatingUser }) {
            account.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking,
                granted: true, PrivacyNoticeVersions.Current, start.AddDays(-3));
        }
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
        var cyclic = FastingPlan.CreateCyclic(eatingUser.Id, 1, 1, 16, 8, start.Date, start.AddDays(-2));
        var window = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        window.UpdateCheckIn(2, 4, 4, [], checkInNotes: null, start.AddHours(1));
        var eating = FastingOccurrence.Create(cyclic.Id, eatingUser.Id, FastingOccurrenceKind.EatDay, start.AddHours(-1), 2, 8);
        context.AddRange(user, eatingUser, plan, cyclic, window, eating);
        await context.SaveChangesAsync();

        var repository = new FastingOccurrenceRepository(context.FastingOccurrences, new UserRelatedDataReadService(context.Users));
        DateTime target = start.AddHours(16);
        FastingNotificationPage page = await repository.GetNotificationPageAsync(target, after: null, 1, CancellationToken.None);
        Assert.Equal(window.Id, Assert.Single(page.Candidates).Occurrence.Id);
        FastingNotificationState? state = await repository.GetActiveNotificationStateAsync(eatingUser.Id, CancellationToken.None);
        Assert.NotNull(state);
        Assert.Equal(FastingOccurrenceKind.EatDay, state.Kind);

        window.AdvanceNotificationProgress(target);
        await context.SaveChangesAsync();
        Assert.Empty((await repository.GetNotificationPageAsync(start.AddHours(24), after: null, 256, CancellationToken.None)).Candidates);
    }

    [RequiresDockerFact]
    public async Task EmptyFastingAndCancelledReads_DoNotInvokeUserReader() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        IUserFastingReminderReadService users = Substitute.For<IUserFastingReminderReadService>();
        var repository = new FastingOccurrenceRepository(context.FastingOccurrences, users);
        Assert.Empty((await repository.GetNotificationPageAsync(DateTime.UtcNow, after: null, 256, CancellationToken.None)).Candidates);
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => repository.GetNotificationPageAsync(DateTime.UtcNow, after: null, 256, cancelled.Token));
        Assert.Empty(users.ReceivedCalls());
        var comments = new RecipeCommentRepository(context.RecipeComments, new UserRelatedDataReadService(context.Users));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => comments.GetPagedReadModelsByRecipeAsync(
            RecipeId.New(), 1, 10, cancellationToken: cancelled.Token));
    }
}
