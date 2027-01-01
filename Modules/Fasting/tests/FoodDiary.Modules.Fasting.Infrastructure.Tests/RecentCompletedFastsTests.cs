using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Application.Abstractions.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Fasting.Infrastructure.Tests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecentCompletedFastsTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Preview_FiltersByEndAndKindBeforeTakingThree_WithoutChangingStartBasedHistoryAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("fasting-preview@example.test", "hash");
        var other = User.Create("fasting-other@example.test", "hash");
        var from = new DateTime(2030, 8, 19, 21, 0, 0, DateTimeKind.Utc);
        DateTime to = from.AddDays(7).AddTicks(-10);
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 3, 16, 8, from.Date, from.AddDays(-3));
        var otherPlan = FastingPlan.CreateExtended(other.Id, FastingProtocol.Fast36, 36, from);
        var interrupted = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, from.AddDays(5), 8);
        interrupted.Interrupt(from.AddDays(5).AddHours(1));
        db.AddRange(user, other, plan, otherPlan, interrupted,
            Completed(plan, FastingOccurrenceKind.FastDay, 1, from.AddHours(-24), from),
            Completed(plan, FastingOccurrenceKind.FastingWindow, 2, from.AddHours(8), from.AddDays(1)),
            Completed(plan, FastingOccurrenceKind.FastDay, 3, from.AddDays(1), from.AddDays(2)),
            Completed(plan, FastingOccurrenceKind.EatDay, 4, from.AddDays(2), from.AddDays(3)),
            Completed(plan, FastingOccurrenceKind.EatingWindow, 5, from.AddDays(3), from.AddDays(3).AddHours(8)),
            Completed(plan, FastingOccurrenceKind.FastingWindow, 6, from.AddDays(6), to),
            Completed(plan, FastingOccurrenceKind.FastDay, 7, to, to.AddDays(1)),
            Completed(otherPlan, FastingOccurrenceKind.FastDay, 1, from.AddDays(4), from.AddDays(6)));
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var repository = new FastingOccurrenceRepository(db.FastingOccurrences, users: null!);
        IReadOnlyList<CompletedFastReadModel> preview = await repository.GetRecentCompletedFastsAsync(
            user.Id, from, to, 3, CancellationToken.None);
        Assert.Equal([to, from.AddDays(2), from.AddDays(1)], preview.Select(row => row.EndedAtUtc));

        IReadOnlyList<CompletedFastReadModel> firstDay = await repository.GetRecentCompletedFastsAsync(
            user.Id, from, from.AddDays(1).AddTicks(-1), 3, CancellationToken.None);
        Assert.Equal(new CompletedFastReadModel(from.AddHours(-24), from), Assert.Single(firstDay));

        (IReadOnlyList<FastingOccurrenceReadModel> history, _) = await repository.GetPagedByUserReadModelsAsync(
            user.Id, 1, 10, from, to, FastingOccurrenceStatus.Completed, sessionId: null, CancellationToken.None);
        (IReadOnlyList<FastingOccurrenceReadModel> selected, int selectedCount) = await repository.GetPagedByUserReadModelsAsync(
            user.Id, 1, 1, sessionId: interrupted.Id.Value);
        (IReadOnlyList<FastingOccurrenceReadModel> unauthorized, int unauthorizedCount) = await repository.GetPagedByUserReadModelsAsync(
            other.Id, 1, 1, sessionId: interrupted.Id.Value);
        Assert.Multiple(
            () => Assert.Equal(interrupted.Id, Assert.Single(selected).Id),
            () => Assert.Equal(1, selectedCount),
            () => Assert.Empty(unauthorized),
            () => Assert.Equal(0, unauthorizedCount),
            () => Assert.Contains(history, row => row.Kind == FastingOccurrenceKind.EatDay),
            () => Assert.Contains(history, row => row.EndedAtUtc > to),
            () => Assert.DoesNotContain(history, row => row.StartedAtUtc < from),
            () => Assert.Empty(db.ChangeTracker.Entries()));
    }

    private static FastingOccurrence Completed(FastingPlan plan, FastingOccurrenceKind kind, int sequence, DateTime start, DateTime end) {
        var occurrence = FastingOccurrence.Create(plan.Id, plan.UserId, kind, start, sequence);
        occurrence.Complete(end);
        return occurrence;
    }
}
