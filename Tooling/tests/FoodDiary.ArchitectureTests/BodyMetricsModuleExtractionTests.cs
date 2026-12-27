namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class BodyMetricsModuleExtractionTests {
    [Fact]
    public void RuntimeRepositoriesReceiveOnlyOwnedSetsFromModuleContext() {
        string registration = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "Modules/BodyMetrics/Infrastructure/ModuleRegistration.cs"));
        Assert.Contains("CreateModuleContext<BodyMetricsDbContext>", registration, StringComparison.Ordinal);
        foreach (string kind in new[] { "Weight", "Waist" }) {
            string repository = File.ReadAllText(ArchitectureTestPaths.FromRoot(
                $"Modules/BodyMetrics/Infrastructure/Persistence/{kind}EntryRepository.cs"));
            Assert.Contains($"DbSet<{kind}Entry> entries", repository, StringComparison.Ordinal);
            Assert.DoesNotContain("FoodDiaryDbContext", repository, StringComparison.Ordinal);
            Assert.Contains($"GetRequiredService<BodyMetricsDbContext>().{kind}Entries", registration, StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData("WeightEntries")]
    [InlineData("WaistEntries")]
    public void BodyMetricsApplicationSource_LivesOnlyInExtractedAssembly(string feature) {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application.BodyMetrics", feature);
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Application", feature);

        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot(
            "Modules",
            "BodyMetrics",
            "Application",
            "FoodDiary.Modules.BodyMetrics.Application.csproj")));
    }

    [Fact]
    public void CoreApplication_DoesNotReferenceExtractedBodyMetricsAssembly() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Shared/FoodDiary.Application.Runtime/FoodDiary.Application.Runtime.csproj");

        Assert.DoesNotContain("FoodDiary.Modules.BodyMetrics.Application", references, StringComparer.Ordinal);
    }

    [Fact]
    public void ExtractedBodyMetricsAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/BodyMetrics/Application/FoodDiary.Modules.BodyMetrics.Application.csproj");
        string[] expectedReferences = ["FoodDiary.Application.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.BodyMetrics.Application.Abstractions", "FoodDiary.Modules.BodyMetrics.Contracts", "FoodDiary.Modules.BodyMetrics.Domain", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"];

        Assert.Equal(expectedReferences, references);
    }

    [Fact]
    public void BodyMetricsDomain_LivesOnlyInModuleProject_WithoutInverseUserNavigations() {
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain", "Entities", "Tracking", "WeightEntry.cs")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain", "Entities", "Tracking", "WaistEntry.cs")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain", "ValueObjects", "Ids", "WeightEntryId.cs")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain", "ValueObjects", "Ids", "WaistEntryId.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Domain", "FoodDiary.Modules.BodyMetrics.Domain.csproj")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Domain", "Entities", "Tracking", "WeightEntry.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "BodyMetrics", "Domain", "Entities", "Tracking", "WaistEntry.cs")));

        string userSource = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules", "Users", "Domain", "Entities", "User.cs"));
        Assert.DoesNotContain("WeightEntry", userSource, StringComparison.Ordinal);
        Assert.DoesNotContain("WaistEntry", userSource, StringComparison.Ordinal);

        foreach ((string feature, string navigation) in new[] { ("WeightEntry", "WeightEntries"), ("WaistEntry", "WaistEntries") }) {
            string configurationSource = File.ReadAllText(ArchitectureTestPaths.FromRoot(
                "FoodDiary.Infrastructure", "Persistence", "Composition", "BodyMetricsCrossModuleRelationships.cs"));
            Assert.Contains($"modelBuilder.Entity<{feature}>().HasOne<User>()", configurationSource, StringComparison.Ordinal);
            Assert.Contains(".WithMany()", configurationSource, StringComparison.Ordinal);
            Assert.DoesNotContain($"u => u.{navigation}", configurationSource, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void BodyMetricsOwnedContracts_LiveInModuleAbstractions() {
        Assert.False(Directory.Exists(ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Application.Contracts", "WeightEntries")));
        Assert.False(Directory.Exists(ArchitectureTestPaths.FromRoot("Shared", "FoodDiary.Application.Contracts", "WaistEntries")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot(
            "Modules", "BodyMetrics", "Application.Abstractions", "FoodDiary.Modules.BodyMetrics.Application.Abstractions.csproj")));
    }

    [Theory]
    [InlineData("WeightEntryConfiguration.cs")]
    [InlineData("WaistEntryConfiguration.cs")]
    public void BodyMetricsEntryConfigurations_LiveInModulePersistenceModel(string fileName) {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot(
            "Modules", "BodyMetrics", "PersistenceModel", "Configurations", fileName)));
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterBodyMetricsModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));

        Assert.Contains("AddBodyMetricsModule()", source, StringComparison.Ordinal);
    }
}
