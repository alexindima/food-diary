namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ExercisesModuleExtractionTests {
    [Fact]
    public void RuntimeRepositoryReceivesOnlyItsOwnedSet() {
        string registration = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Exercises/Infrastructure/ModuleRegistration.cs"));
        string repository = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Exercises/Infrastructure/Persistence/ExerciseEntryRepository.cs"));
        Assert.Contains("CreateModuleContext<ExercisesDbContext>", registration, StringComparison.Ordinal);
        Assert.Contains("GetRequiredService<ExercisesDbContext>().ExerciseEntries", registration, StringComparison.Ordinal);
        Assert.Contains("DbSet<ExerciseEntry> entries", repository, StringComparison.Ordinal);
        Assert.DoesNotContain("FoodDiaryDbContext", repository, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Entities/Tracking/ExerciseEntry.cs")]
    [InlineData("Enums/ExerciseType.cs")]
    [InlineData("ValueObjects/Ids/ExerciseEntryId.cs")]
    public void DomainOwnership_IsExclusiveToExercises(string relativePath) {
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain", relativePath)));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "Exercises", "Domain", relativePath)));
        Assert.Equal(["FoodDiary.Domain.Primitives", "FoodDiary.Modules.Users.Domain.Contracts"], ProjectReferenceReader.ReadProjectReferences(
            "Modules/Exercises/Domain/FoodDiary.Modules.Exercises.Domain.csproj"));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain/FoodDiary.Domain.csproj")));
    }

    [Fact]
    public void PersistenceModel_IsExplicitAndDoesNotReverseInfrastructureDependency() {
        string context = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "FoodDiary.Infrastructure", "Persistence", "FoodDiaryDbContext.cs"));
        Assert.Contains("ApplyExercisesPersistenceModel()", context, StringComparison.Ordinal);
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj");
        Assert.Contains("FoodDiary.Modules.Exercises.PersistenceModel", references, StringComparer.Ordinal);
        Assert.DoesNotContain("FoodDiary.Modules.Exercises.Infrastructure", references, StringComparer.Ordinal);
    }

    [Fact]
    public void FocusedTests_HaveNoDonorCopies() {
        Assert.False(Directory.Exists(ArchitectureTestPaths.FromRoot("tests", "FoodDiary.Application.Tests", "Exercises")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("tests", "FoodDiary.Domain.Tests", "Domain", "ExerciseEntryInvariantTests.cs")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot(
            "tests", "FoodDiary.Domain.Tests", "Domain", "TrackingEntryInvariantTests.cs")));
    }

    [Fact]
    public void ExercisesApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Exercises");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Exercises", "Application");
        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedExercisesAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Exercises/Application/FoodDiary.Modules.Exercises.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.Exercises.Application.Abstractions", "FoodDiary.Modules.Exercises.Contracts", "FoodDiary.Modules.Exercises.Domain", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"], references);
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterExercisesModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddExercisesModule()", source, StringComparison.Ordinal);
    }
}
