namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class QueryReadBoundaryScannerTests {
    [Theory]
    [InlineData("IUnitOfWork", true)]
    [InlineData("ISimilarName", false)]
    public void QueryCommits_AreRecognizedBySymbol(string dependency, bool violates) {
        string source = $$"""
            using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
            interface ISimilarName { Task SaveChangesAsync(); }
            class Query({{dependency}} service) { Task Handle() => service.SaveChangesAsync(); }
            """;
        string[] violations = QueryReadBoundaryScanner.FindViolations([("Query.cs", source)]);
        Assert.Equal(violates, violations.Length > 0);
    }

    [Theory]
    [InlineData("IWriteCapability", true)]
    [InlineData("IAchievementAwardService", true)]
    [InlineData("System.Func<IAchievementAwardService>", true)]
    [InlineData("IAchievementBadgeReader", false)]
    [InlineData("IUserNotificationProfileService", true)]
    [InlineData("IUserNotificationProfileReadService", false)]
    [InlineData("IUserEmailRecipientReader", false)]
    [InlineData("IUserCalendarProfileReadService", false)]
    [InlineData("IUserDiaryGoalsReadService", false)]
    [InlineData("System.Func<IAchievementBadgeReader>", false)]
    public void QueryDependencies_AreCheckedEvenWhenOnlyScalarsAreReturned(string dependency, bool violates) {
        string source = $$"""
            using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
            using FoodDiary.Modules.Gamification.Application.Common;
            using FoodDiary.Modules.Users.Contracts.Common;
            class Query({{dependency}} service) { int Handle() => 0; }
            """;
        string[] violations = QueryReadBoundaryScanner.FindViolations([("Query.cs", source)]);
        Assert.Equal(violates, violations.Length > 0);
    }

    [Theory]
    [InlineData("Item", true)]
    [InlineData("Task<Item>", true)]
    [InlineData("Task<IReadOnlyList<Item>>", true)]
    [InlineData("Item[]", true)]
    [InlineData("Task<(IReadOnlyList<Item> Items, int Total)>", true)]
    [InlineData("Task<int>", false)]
    [InlineData("Task<bool>", false)]
    [InlineData("Task<IReadOnlyList<ItemModel>>", false)]
    public void Queries_AreCheckedByReturnedTypesInsteadOfRepositoryNames(string returnType, bool violates) {
        string source = $$"""
            using FoodDiary.Modules.Example.Domain.Entities;
            class ItemModel;
            interface IExampleReadRepository { {{returnType}} Read(); }
            class Query(IExampleReadRepository repository) { object Handle() => repository.Read(); }
            namespace FoodDiary.Modules.Example.Domain.Entities { class Item; }
            """;
        Assert.Equal(violates, QueryReadBoundaryScanner.FindViolations([("Query.cs", source)]).Length > 0);
    }
}
