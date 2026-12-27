namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ProductsModuleExtractionTests {
    [Theory]
    [InlineData("Application/FoodDiary.Modules.Products.Application.csproj")]
    [InlineData("Application.Abstractions/FoodDiary.Modules.Products.Application.Abstractions.csproj")]
    [InlineData("Contracts/FoodDiary.Modules.Products.Contracts.csproj")]
    [InlineData("Domain.Contracts/FoodDiary.Modules.Products.Domain.Contracts.csproj")]
    [InlineData("Domain/FoodDiary.Modules.Products.Domain.csproj")]
    [InlineData("Infrastructure/FoodDiary.Modules.Products.Infrastructure.csproj")]
    [InlineData("PersistenceModel/FoodDiary.Modules.Products.PersistenceModel.csproj")]
    [InlineData("tests/FoodDiary.Modules.Products.Application.Tests/FoodDiary.Modules.Products.Application.Tests.csproj")]
    [InlineData("tests/FoodDiary.Modules.Products.Domain.Tests/FoodDiary.Modules.Products.Domain.Tests.csproj")]
    [InlineData("tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests.csproj")]
    public void OwnedLayer_HasPhysicalProject(string relativePath) {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "Products", relativePath)));
    }

    [Theory]
    [InlineData("FoodDiary.Modules.Products.Application")]
    [InlineData("FoodDiary.Application.Abstractions/Products")]
    [InlineData("FoodDiary.Infrastructure/Persistence/Products")]
    [InlineData("FoodDiary.Infrastructure/Persistence/Configurations/Products")]
    public void DonorFolder_HasNoRemainingSources(string relativePath) {
        string path = ArchitectureTestPaths.FromRoot(relativePath);
        Assert.Empty(Directory.Exists(path) ? SourceScanner.SourceFiles(path) : []);
    }

    [Fact]
    public void ProductDomainOwnership_IsPhysicalAndAcyclic() {
        string user = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Users/Domain/Entities/User.cs"));
        string product = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Products/Domain/Entities/Product.cs"));
        string ingredient = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Recipes/Domain/Entities/RecipeIngredient.cs"));
        string mealItem = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Meals/Domain/Entities/MealItem.cs"));
        Assert.DoesNotContain("IReadOnlyCollection<Product> Products", user, StringComparison.Ordinal);
        Assert.DoesNotContain("IReadOnlyCollection<MealItem> MealItems", product, StringComparison.Ordinal);
        Assert.DoesNotContain("RecipeIngredient", product, StringComparison.Ordinal);
        Assert.DoesNotContain("UsdaFood? UsdaFood", product, StringComparison.Ordinal);
        Assert.DoesNotContain("Product? Product", ingredient, StringComparison.Ordinal);
        Assert.DoesNotContain("Product? Product", mealItem, StringComparison.Ordinal);
        Assert.DoesNotContain("ApplyProductSnapshot(Product product)", mealItem, StringComparison.Ordinal);
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain/FoodDiary.Domain.csproj")));
    }

    [Fact]
    public void CentralDomainTests_DoNotOwnProductAggregateCoverage() {
        string tests = ArchitectureTestPaths.FromRoot("tests/FoodDiary.Domain.Tests");
        Assert.Empty(SourceScanner.FindLinePatternViolations(tests, [
            "Entities.Products",
            "ProductNutrition",
            "ProductIdentityState",
            "ProductIdentityUpdate",
            "ProductMeasurementState",
            "ProductMeasurementNutritionUpdate",
            "ProductMediaState",
        ]));
        // Score invariants belong to the score owner; the horizontal donor is retired.
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot(
            "tests/FoodDiary.Domain.Tests/FoodDiary.Domain.Tests.csproj")));
        Assert.Contains("FoodDiary.Modules.Products.FoodQuality.csproj", File.ReadAllText(
            ArchitectureTestPaths.FromRoot("Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/FoodDiary.Modules.Products.Domain.Tests.csproj")),
            StringComparison.Ordinal);
    }

    [Fact]
    public void ConsumedContracts_DoNotExposeAggregateRepositories() {
        string contracts = ArchitectureTestPaths.FromRoot("Modules/Products/Contracts");
        Assert.Empty(SourceScanner.FindLinePatternViolations(contracts, [
            "FoodDiary.Domain.Entities",
            "IProductRepository",
            "IProductReadRepository",
            "IProductWriteRepository",
        ]));
        string writePort = File.ReadAllText(ArchitectureTestPaths.FromRoot(
            "Modules/Products/Application.Abstractions/Common/IProductWriteRepository.cs"));
        Assert.DoesNotContain("IProductWriteRepository : IProductReadRepository", writePort, StringComparison.Ordinal);
    }

    [Fact]
    public void JobManager_ComposesPersistenceWithoutAddingProductHandlers() {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot("FoodDiary.JobManager/Program.cs"));
        Assert.Contains("AddProductsPersistence()", source, StringComparison.Ordinal);
        Assert.DoesNotContain("AddProductsModule()", source, StringComparison.Ordinal);
        Assert.DoesNotContain("AddProductsApplication()", source, StringComparison.Ordinal);
    }

    [Fact]
    public void PersistenceModelAndTransactionBoundary_AreExplicit() {
        string context = File.ReadAllText(ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure/Persistence/FoodDiaryDbContext.cs"));
        Assert.Contains("ApplyProductsPersistenceModel()", context, StringComparison.Ordinal);
        string infrastructure = ArchitectureTestPaths.FromRoot("Modules/Products/Infrastructure");
        string runner = Path.GetFullPath(Path.Combine(infrastructure, "Persistence", "Products", "EfProductMutationTransactionRunner.cs"));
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
        Assert.DoesNotContain("FoodDiary.Modules.Products.Infrastructure", ProjectReferenceReader.ReadProjectReferences(
            "FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj"), StringComparer.Ordinal);
    }

    [Fact]
    public void ProductsApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Products");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Products", "Application");
        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedProductsAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Products/Application/FoodDiary.Modules.Products.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Authentication.Contracts", "FoodDiary.Domain.Primitives", "FoodDiary.Mediator", "FoodDiary.Modules.Favorites.Contracts", "FoodDiary.Modules.Favorites.Domain.Contracts", "FoodDiary.Modules.Images.Service.Contracts", "FoodDiary.Modules.OpenFoodFacts.Contracts", "FoodDiary.Modules.Products.Application.Abstractions", "FoodDiary.Modules.Products.Contracts", "FoodDiary.Modules.Products.Domain", "FoodDiary.Modules.Products.Domain.Contracts", "FoodDiary.Modules.Products.FoodQuality", "FoodDiary.Modules.RecentItems.Contracts", "FoodDiary.Modules.Usda.Contracts", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"], references);
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterProductsModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddProductsModule()", source, StringComparison.Ordinal);
    }
}
