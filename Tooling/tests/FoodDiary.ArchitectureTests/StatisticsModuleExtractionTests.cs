namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class StatisticsModuleExtractionTests {
    [Fact]
    public void StatisticsApplicationSource_LivesOnlyInExtractedAssembly() {
        string originalLegacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Statistics");
        string extractedLegacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Modules.Statistics.Application");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Statistics", "Application");
        Assert.Empty(Directory.Exists(originalLegacyRoot) ? SourceScanner.SourceFiles(originalLegacyRoot) : []);
        Assert.False(Directory.Exists(extractedLegacyRoot), $"Legacy project directory still exists: {extractedLegacyRoot}");
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedStatisticsAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Statistics/Application/FoodDiary.Modules.Statistics.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.BodyMetrics.Contracts", "FoodDiary.Modules.Hydration.Contracts", "FoodDiary.Modules.Meals.Contracts", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"], references);
    }

    [Fact]
    public void StatisticsApplicationAssembly_UsesCanonicalProjectIdentity() {
        string project = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "Modules",
            "Statistics",
            "Application",
            "FoodDiary.Modules.Statistics.Application.csproj"));

        Assert.DoesNotContain("<AssemblyName>", project, StringComparison.Ordinal);
        Assert.DoesNotContain("<RootNamespace>", project, StringComparison.Ordinal);
    }

    [Fact]
    public void StatisticsModule_DoesNotCreateUnownedLayers() {
        string moduleRoot = ArchitectureTestPaths.FromRoot("Modules", "Statistics");

        Assert.False(Directory.Exists(Path.Combine(moduleRoot, "Contracts")));
        Assert.False(Directory.Exists(Path.Combine(moduleRoot, "Domain")));
        Assert.False(Directory.Exists(Path.Combine(moduleRoot, "Infrastructure")));
        Assert.False(Directory.Exists(Path.Combine(moduleRoot, "Application", "Abstractions")));
    }

    [Fact]
    public void StatisticsOwnedTests_LiveUnderLogicalModule() {
        string legacyTestsRoot = ArchitectureTestPaths.FromRoot("tests", "FoodDiary.Application.Tests", "Statistics");
        string moduleTestsRoot = ArchitectureTestPaths.FromRoot(
            "Modules",
            "Statistics",
            "tests",
            "FoodDiary.Modules.Statistics.Application.Tests");

        Assert.Empty(Directory.Exists(legacyTestsRoot) ? SourceScanner.SourceFiles(legacyTestsRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(moduleTestsRoot));
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterStatisticsModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddStatisticsModule()", source, StringComparison.Ordinal);
    }
}
