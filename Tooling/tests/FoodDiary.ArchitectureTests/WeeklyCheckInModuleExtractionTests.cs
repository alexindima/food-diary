namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyCheckInModuleExtractionTests {
    [Fact]
    public void WeeklyCheckInApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Modules.WeeklyCheckIn.Application");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "WeeklyCheckIn", "Application");
        Assert.False(Directory.Exists(legacyRoot), $"Legacy project directory still exists: {legacyRoot}");
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedWeeklyCheckInAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/WeeklyCheckIn/Application/FoodDiary.Modules.WeeklyCheckIn.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.Ai.Contracts", "FoodDiary.Modules.BodyMetrics.Contracts", "FoodDiary.Modules.Hydration.Contracts", "FoodDiary.Modules.Meals.Contracts", "FoodDiary.Modules.Notifications.Contracts", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts", "FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions", "FoodDiary.Modules.WeeklyCheckIn.Domain"], references);
    }

    [Fact]
    public void WeeklyCheckInModule_OwnsAnalysisWithoutIntroducingUnneededContracts() {
        string moduleRoot = ArchitectureTestPaths.FromRoot("Modules", "WeeklyCheckIn");
        Assert.False(Directory.Exists(Path.Combine(moduleRoot, "Contracts")));
        Assert.True(File.Exists(Path.Combine(moduleRoot, "Domain", "Entities", "WeeklyNutritionAnalysis.cs")));
        Assert.True(File.Exists(Path.Combine(moduleRoot, "Application.Abstractions", "IWeeklyAnalysisStore.cs")));
        Assert.True(File.Exists(Path.Combine(moduleRoot, "Infrastructure", "Persistence", "WeeklyAnalysisStore.cs")));
        Assert.True(File.Exists(Path.Combine(moduleRoot, "PersistenceModel", "Configurations", "WeeklyNutritionAnalysisConfiguration.cs")));
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterWeeklyCheckInModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddWeeklyCheckInModule()", source, StringComparison.Ordinal);
    }
}
