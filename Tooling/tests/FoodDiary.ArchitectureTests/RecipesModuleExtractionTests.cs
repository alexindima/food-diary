namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class RecipesModuleExtractionTests {
    [Theory]
    [InlineData("Application/FoodDiary.Modules.Recipes.Application.csproj")]
    [InlineData("Application.Abstractions/FoodDiary.Modules.Recipes.Application.Abstractions.csproj")]
    [InlineData("Contracts/FoodDiary.Modules.Recipes.Contracts.csproj")]
    [InlineData("Domain.Contracts/FoodDiary.Modules.Recipes.Domain.Contracts.csproj")]
    [InlineData("Domain/FoodDiary.Modules.Recipes.Domain.csproj")]
    [InlineData("Infrastructure/FoodDiary.Modules.Recipes.Infrastructure.csproj")]
    [InlineData("PersistenceModel/FoodDiary.Modules.Recipes.PersistenceModel.csproj")]
    [InlineData("tests/FoodDiary.Modules.Recipes.Application.Tests/FoodDiary.Modules.Recipes.Application.Tests.csproj")]
    [InlineData("tests/FoodDiary.Modules.Recipes.Domain.Tests/FoodDiary.Modules.Recipes.Domain.Tests.csproj")]
    public void OwnedLayer_HasPhysicalProject(string relativePath) {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "Recipes", relativePath)));
    }

    [Theory]
    [InlineData("FoodDiary.Modules.Recipes.Application")]
    [InlineData("FoodDiary.Application.Abstractions/Recipes")]
    [InlineData("FoodDiary.Infrastructure/Persistence/Recipes")]
    [InlineData("FoodDiary.Infrastructure/Persistence/Configurations/Recipes")]
    public void DonorFolder_HasNoRemainingSources(string relativePath) {
        string path = ArchitectureTestPaths.FromRoot(relativePath);
        Assert.Empty(Directory.Exists(path) ? SourceScanner.SourceFiles(path) : []);
    }

    [Fact]
    public void RecipeDomainOwnership_IsPhysicalAndOneWay() {
        Assert.True(Directory.Exists(ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Domain")));
        string user = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Users/Domain/Entities/User.cs"));
        string mealItem = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Meals/Domain/Entities/MealItem.cs"));
        string product = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Products/Domain/Entities/Product.cs"));
        Assert.DoesNotContain("IReadOnlyCollection<Recipe> Recipes", user, StringComparison.Ordinal);
        Assert.DoesNotContain("RecipeIngredient", product, StringComparison.Ordinal);
        Assert.DoesNotContain("Recipe? Recipe", mealItem, StringComparison.Ordinal);
        Assert.DoesNotContain("ApplyRecipeSnapshot(Recipe recipe)", mealItem, StringComparison.Ordinal);
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain/FoodDiary.Domain.csproj")));
        Assert.Equal(["FoodDiary.Domain.Primitives"], ProjectReferenceReader.ReadProjectReferences(
            "Modules/Recipes/Domain.Contracts/FoodDiary.Modules.Recipes.Domain.Contracts.csproj"));
    }

    [Fact]
    public void PersistenceModelAndTransactionBoundary_AreExplicit() {
        string context = File.ReadAllText(ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure/Persistence/FoodDiaryDbContext.cs"));
        Assert.Contains("ApplyRecipesPersistenceModel()", context, StringComparison.Ordinal);
        string infrastructure = ArchitectureTestPaths.FromRoot("Modules/Recipes/Infrastructure");
        string runner = Path.GetFullPath(Path.Combine(infrastructure, "Persistence", "Recipes", "EfRecipeMutationTransactionRunner.cs"));
        string runnerSource = File.ReadAllText(runner);
        Assert.Contains("coordinator.ExecuteSerializableAsync(operation, cancellationToken)", runnerSource, StringComparison.Ordinal);
        Assert.DoesNotContain("FoodDiaryDbContext", runnerSource, StringComparison.Ordinal);
        string coordinator = File.ReadAllText(ArchitectureTestPaths.FromRoot("Shared/FoodDiary.Persistence.Runtime/Persistence/Shared/EfModuleTransactionCoordinator.cs"));
        Assert.Contains("IsolationLevel.Serializable", coordinator, StringComparison.Ordinal);
        Assert.DoesNotContain("RecipeCompositionTransactionLock", runnerSource, StringComparison.Ordinal);
        Assert.DoesNotContain("BeginTransactionAsync", runnerSource, StringComparison.Ordinal);
        string flushOwner = Assert.Single(SourceScanner.SourceFiles(infrastructure), path =>
            File.ReadAllText(path).Contains("SaveChangesAsync(", StringComparison.Ordinal));
        Assert.Equal(runner, Path.GetFullPath(flushOwner));
        string flush = Assert.Single(File.ReadLines(flushOwner), line => line.Contains("SaveChangesAsync(", StringComparison.Ordinal));
        Assert.Equal("return unitOfWork.SaveChangesAsync(cancellationToken);", flush.Trim());
        Assert.Contains("if (coordinator.CurrentTransaction is null)", runnerSource, StringComparison.Ordinal);
        Assert.DoesNotContain("FoodDiary.Modules.Recipes.Infrastructure", ProjectReferenceReader.ReadProjectReferences(
            "FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj"), StringComparer.Ordinal);
    }

    [Fact]
    public void RecipesApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Recipes");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Application");
        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedRecipesAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Recipes/Application/FoodDiary.Modules.Recipes.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Domain.Primitives", "FoodDiary.Mediator", "FoodDiary.Modules.Favorites.Contracts", "FoodDiary.Modules.Favorites.Domain.Contracts", "FoodDiary.Modules.Images.Service.Contracts", "FoodDiary.Modules.Products.Contracts", "FoodDiary.Modules.Products.Domain.Contracts", "FoodDiary.Modules.Products.FoodQuality", "FoodDiary.Modules.RecentItems.Contracts", "FoodDiary.Modules.Recipes.Application.Abstractions", "FoodDiary.Modules.Recipes.Contracts", "FoodDiary.Modules.Recipes.Domain", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts", "FoodDiary.Nutrition.Contracts"], references);
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterRecipesModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddRecipesModule()", source, StringComparison.Ordinal);
    }
}
