using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class UserRelatedReadBoundaryTests {
    [Fact]
    public void NotificationPreferences_HaveSeparateReadAndWriteContracts() {
        Type writer = typeof(IUserNotificationProfileService);
        Assert.Equal(typeof(IWriteCapability), Assert.Single(writer.GetInterfaces()));
        Assert.Equal(nameof(IUserNotificationProfileService.UpdatePreferencesAsync), Assert.Single(writer.GetMethods()).Name);
        Assert.False(typeof(IWriteCapability).IsAssignableFrom(typeof(IUserNotificationProfileReadService)));
    }

    [Theory]
    [InlineData("Statistics", "Application")]
    [InlineData("McpIntegration", "Presentation")]
    public void DiaryConsumers_DoNotAcquireTheDashboardProfile(string module, string layer) {
        Assert.Empty(SourceScanner.FindLinePatternViolations(
            ArchitectureTestPaths.FromRoot("Modules", module, layer),
            [nameof(IUserDashboardProfileReadService), nameof(IUserDashboardProfileReadService.GetDashboardProfileAsync)],
            requireSourceRoot: true));
    }

    [Theory]
    [InlineData("Fasting")]
    [InlineData("RecipeCommunity")]
    public void Consumers_UseUsersContractsWithoutReadingUsersSet(string module) {
        string path = $"Modules/{module}/Infrastructure/FoodDiary.Modules.{module}.Infrastructure.csproj";
        string[] references = ProjectReferenceReader.ReadProjectReferences(path);
        Assert.Contains("FoodDiary.Modules.Users.Contracts", references, StringComparer.Ordinal);
        Assert.Contains("FoodDiary.Modules.Users.Domain.Contracts", references, StringComparer.Ordinal);
        Assert.DoesNotContain("FoodDiary.Modules.Users.Domain", references, StringComparer.Ordinal);
        foreach (string file in Directory.GetFiles(ArchitectureTestPaths.FromRoot($"Modules/{module}/Infrastructure/Persistence"), "*.cs", SearchOption.AllDirectories)) {
            string source = File.ReadAllText(file);
            Assert.DoesNotContain("context.Users", source, StringComparison.Ordinal);
            Assert.DoesNotContain("Set<User>", source, StringComparison.Ordinal);
            Assert.DoesNotContain("Domain.Entities.Users", source, StringComparison.Ordinal);
        }
    }
}
