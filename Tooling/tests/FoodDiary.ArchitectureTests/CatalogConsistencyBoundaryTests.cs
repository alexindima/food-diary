using System.Reflection;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.Recipes.Application.Queries.ExportCatalogRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Contracts.Common;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class CatalogConsistencyBoundaryTests {
    [Fact]
    public void CatalogPages_RequireASnapshotWithFiniteDatabaseWork() {
        Type[] recipes = [.. typeof(GetRecipesQueryHandler).Assembly.ExportedTypes
            .Where(type => type.GetInterfaces().Any(contract => contract.IsGenericType &&
                contract.GetGenericTypeDefinition() == typeof(IQueryHandler<,>)))
            .Where(type => type.GetConstructors().SelectMany(ctor => ctor.GetParameters()).Any(parameter =>
                parameter.ParameterType == typeof(IRecipeOverviewReadService) || parameter.ParameterType == typeof(RecentRecipeLoader)))];
        Assert.Contains(typeof(GetRecipesQueryHandler), recipes);
        Assert.Contains(typeof(GetRecipesOverviewQueryHandler), recipes);
        Assert.Contains(typeof(ExportCatalogRecipesQueryHandler), recipes);
        foreach (Type handler in recipes.Append(typeof(GetMealPlansQueryHandler))) {
            ConstructorInfo constructor = Assert.Single(handler.GetConstructors());
            Assert.Contains(constructor.GetParameters(), parameter =>
                parameter.ParameterType == typeof(IReadSnapshotExecutor) && !parameter.IsOptional);
            FieldInfo field = Assert.Single(handler.GetFields(BindingFlags.Static | BindingFlags.NonPublic),
                candidate => candidate.IsInitOnly && candidate.FieldType == typeof(ReadSnapshotBudget));
            ReadSnapshotBudget budget = Assert.IsType<ReadSnapshotBudget>(field.GetValue(obj: null));
            bool export = handler == typeof(ExportCatalogRecipesQueryHandler);
            Assert.InRange(budget.Timeout, TimeSpan.FromMilliseconds(1), TimeSpan.FromSeconds(export ? 60 : 15));
            Assert.InRange(budget.MaximumQueries, 1, export ? 400 : 32);
        }
    }

    [Theory]
    [InlineData("Products", "DuplicateProduct", "CreateWithMeasurements")]
    [InlineData("Recipes", "DuplicateRecipe", "Create")]
    [InlineData("Recipes", "DuplicateRecipe", "AddStep")]
    public void CatalogDuplicates_CopyManagedUrlAndIdOnlyForTheSameOwner(string module, string feature, string factory) {
        string path = ArchitectureTestPaths.FromRoot("Modules", module, "Application", "Commands", feature, $"{feature}CommandHandler.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
        InvocationExpressionSyntax creation = Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(), call =>
            call.Expression is MemberAccessExpressionSyntax member && string.Equals(member.Name.Identifier.ValueText, factory, StringComparison.Ordinal));

        ConditionalExpressionSyntax id = GuardedArgument(creation, "ImageAssetId");
        ConditionalExpressionSyntax url = GuardedArgument(creation, "ImageUrl");
        BinaryExpressionSyntax allowed = Assert.IsType<BinaryExpressionSyntax>(url.Condition);
        Assert.True(allowed.IsKind(SyntaxKind.LogicalOrExpression));
        Assert.True(SyntaxFactory.AreEquivalent(allowed.Left, id.Condition));
        IsPatternExpressionSyntax independent = Assert.IsType<IsPatternExpressionSyntax>(allowed.Right);
        Assert.True(SyntaxFactory.AreEquivalent(independent.Expression, id.WhenTrue));
        Assert.True(Assert.IsType<ConstantPatternSyntax>(independent.Pattern).Expression.IsKind(SyntaxKind.NullLiteralExpression));
    }

    [Theory]
    [InlineData("CreateProduct", "CreateProductCommandHandler")]
    [InlineData("UpdateProduct", "ProductUpdateApplier")]
    public void ProductGalleryReplacement_MakesOneExplicitCoverDecision(string feature, string owner) {
        string folder = ArchitectureTestPaths.FromRoot("Modules", "Products", "Application", "Commands", feature);
        IEnumerable<InvocationExpressionSyntax> replacements = Directory.EnumerateFiles(folder, "*.cs", SearchOption.AllDirectories)
            .SelectMany(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path), path: path).GetRoot()
                .DescendantNodes().OfType<InvocationExpressionSyntax>())
            .Where(call => call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ReplaceImages" });
        InvocationExpressionSyntax replacement = Assert.Single(replacements);
        Assert.Equal($"{owner}.cs", Path.GetFileName(replacement.SyntaxTree.FilePath));
        Assert.Contains(replacement.ArgumentList.Arguments,
            argument => argument.NameColon?.Name.Identifier.ValueText is "externalCoverUrl" &&
                !argument.Expression.IsKind(SyntaxKind.NullLiteralExpression));
    }

    [Fact]
    public void RecipePublication_RequiresAVisiblePreviewToIssueADraftRevision() {
        string path = ArchitectureTestPaths.FromRoot("Modules", "Recipes", "Application", "Services", "RecipePublicationDraft.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
        AssignmentExpressionSyntax revision = Assert.Single(root.DescendantNodes().OfType<AssignmentExpressionSyntax>(),
            expression => expression.Left is IdentifierNameSyntax { Identifier.ValueText: "Revision" });
        ConditionalExpressionSyntax guard = Assert.IsType<ConditionalExpressionSyntax>(revision.Right);
        const string missingOrIncompletePreview = "preview is null || current.HasHiddenIngredients() || preview.HasHiddenIngredients()";
        Assert.True(SyntaxFactory.AreEquivalent(SyntaxFactory.ParseExpression(missingOrIncompletePreview), guard.Condition),
            "RecipePublicationDraft.cs must withhold the draft revision for a missing preview or hidden ingredients in either version.");
        Assert.True(guard.WhenTrue.IsKind(SyntaxKind.NullLiteralExpression));
        Assert.True(SyntaxFactory.AreEquivalent(SyntaxFactory.ParseExpression("EditRevision(current.Revision, state)"), guard.WhenFalse),
            "RecipePublicationDraft.cs must bind the visible draft to the current recipe revision and publication state.");
        MethodDeclarationSyntax summary = Assert.Single(root.DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => method.Identifier.ValueText is "WithPublication" && method.ParameterList.Parameters.Any(
                parameter => parameter.Type is GenericNameSyntax { Identifier.ValueText: "IReadOnlyDictionary" }));
        InvocationExpressionSyntax projection = Assert.IsType<InvocationExpressionSyntax>(summary.ExpressionBody?.Expression);
        Assert.Contains(projection.ArgumentList.Arguments, argument =>
            argument.NameColon?.Name.Identifier.ValueText is "preview" && argument.Expression.IsKind(SyntaxKind.NullLiteralExpression));
    }

    private static ConditionalExpressionSyntax GuardedArgument(InvocationExpressionSyntax creation, string property) {
        ArgumentSyntax argument = Assert.Single(creation.ArgumentList.Arguments, candidate =>
            candidate.Expression is ConditionalExpressionSyntax { WhenTrue: MemberAccessExpressionSyntax member } &&
            string.Equals(member.Name.Identifier.ValueText, property, StringComparison.Ordinal));
        ConditionalExpressionSyntax guarded = Assert.IsType<ConditionalExpressionSyntax>(argument.Expression);
        Assert.True(guarded.WhenFalse.IsKind(SyntaxKind.NullLiteralExpression));
        return guarded;
    }
}
