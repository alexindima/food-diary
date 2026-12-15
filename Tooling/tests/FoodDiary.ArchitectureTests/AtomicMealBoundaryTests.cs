using FoodDiary.Modules.Meals.Application.Common;
using System.Reflection;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;
using FoodDiary.Modules.Meals.Domain.Entities;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Mediator;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class AtomicMealBoundaryTests {
    [Fact]
    public void EveryHandlerAcquiringImmediateEvaluationWrites_RequiresAtomicExecution() {
        Type[] consumers = [.. typeof(CreateMealCommand).Assembly.GetTypes()
            .Where(type => type.GetConstructors().Any(constructor => constructor.GetParameters()
                .Any(parameter => parameter.ParameterType == typeof(IMealAchievementEvaluationRequest))))];
        Assert.NotEmpty(consumers);
        foreach (Type consumer in consumers) {
            Type[] handlers = [.. consumer.GetInterfaces().Where(type => type.IsGenericType
                && type.GetGenericTypeDefinition() == typeof(IRequestHandler<,>))];
            Assert.NotEmpty(handlers);
            Assert.All(handlers, handler => Assert.True(typeof(IAtomicCommand).IsAssignableFrom(handler.GetGenericArguments()[0]),
                $"{consumer.FullName} acquires immediate outbox writes; its request must own an atomic handler/save transaction."));
        }
    }

    [Theory]
    [InlineData(typeof(CreateMealCommand))]
    [InlineData(typeof(RepeatMealCommand))]
    [InlineData(typeof(CorrectMealCommand))]
    [InlineData(typeof(UpdateMealCommand))]
    public void MealChangesAndEvaluation_RequireHandlerAndSaveAtomicity(Type request) {
        Assert.True(typeof(IAtomicCommand).IsAssignableFrom(request));
    }

    [Fact]
    public void CommandsAcceptingNewProductQuantities_SerializeTheReadAndSave() {
        Type[] commands = [.. typeof(CreateMealCommand).Assembly.GetTypes()
            .Where(type => typeof(ITransactionalCommand).IsAssignableFrom(type) && type.GetProperties()
                .Any(property => property.PropertyType.IsGenericType &&
                    Enumerable.Contains(property.PropertyType.GetGenericArguments(), typeof(MealItemInput))))];
        Assert.Contains(typeof(CreateMealCommand), commands);
        Assert.Contains(typeof(UpdateMealCommand), commands);
        Assert.All(commands, type => Assert.True(typeof(ISerializableAtomicCommand).IsAssignableFrom(type), type.FullName));
    }

    [Fact]
    public void MealDateWrites_AlwaysUseTheEvaluationAwareOperation() {
        string application = ArchitectureTestPaths.FromRoot("Modules", "Meals", "Application");
        SyntaxTree[] trees = [.. Directory.EnumerateFiles(application, "*.cs", SearchOption.AllDirectories)
            .Where(path => !ArchitectureTestPaths.IsGeneratedOrBuildPath(path))
            .Select(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path), path: path))];
        CSharpCompilation compilation = ArchitectureSourceCompilation.Create(trees);
        var references = new List<string>();
        foreach (SyntaxTree tree in trees) {
            SemanticModel model = compilation.GetSemanticModel(tree);
            foreach (IdentifierNameSyntax name in tree.GetRoot().DescendantNodes().OfType<IdentifierNameSyntax>()
                         .Where(node => node.Identifier.ValueText.Equals(nameof(Meal.UpdateDate), StringComparison.Ordinal))) {
                if (model.GetSymbolInfo(name).Symbol is IMethodSymbol method &&
                    string.Equals(method.ContainingType.ToDisplayString(), typeof(Meal).FullName, StringComparison.Ordinal)) {
                    references.Add(Path.GetRelativePath(application, tree.FilePath));
                }
            }
        }

        Assert.Equal([Path.Combine("Services", "MealDateChange.cs")], references);
    }

    [Fact]
    public void AtomicExecutionPort_DoesNotExposeDatabaseCapabilities() {
        MethodInfo[] methods = typeof(IAtomicCommandExecutor).GetMethods();
        Assert.Equal(["ExecuteAsync", "ExecuteAsync", "ExecuteSerializableAsync", "ExecuteSerializableAsync"],
            methods.Select(method => method.Name).Order(StringComparer.Ordinal), StringComparer.Ordinal);
        Assert.All(methods.GroupBy(method => method.Name, StringComparer.Ordinal), group =>
            Assert.Equal([2, 3], group.Select(method => method.GetParameters().Length).Order()));
        Assert.All(methods, method => {
            Assert.True(method.IsGenericMethodDefinition);
            Type[] parameters = [.. method.GetParameters().Select(parameter => parameter.ParameterType)];
            Assert.Equal(typeof(CancellationToken), parameters[^1]);
            Assert.True(parameters.Length is 2 or 3);
            if (parameters.Length == 3) {
                Assert.Equal(typeof(AtomicOperation), parameters[0]);
            }
            Assert.Equal(typeof(Func<,>), parameters[^2].GetGenericTypeDefinition());
            Assert.Equal(typeof(CancellationToken), parameters[^2].GetGenericArguments()[0]);
        });
        Assert.Empty(typeof(IAtomicCommandExecutor).GetProperties());
        Assert.DoesNotContain(typeof(IAtomicCommandExecutor).Assembly.GetReferencedAssemblies(),
            assembly => assembly.Name!.StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal)
                || assembly.Name.StartsWith("Npgsql", StringComparison.Ordinal));
    }

    [Fact]
    public void ReadComposition_UsesOwnerNutritionPolicy() {
        string path = ArchitectureTestPaths.FromRoot("FoodDiary.ReadModel.Composition", "Recipes", "RecipeOverviewReadService.cs");
        string source = File.ReadAllText(path);
        Assert.Contains("RecipeNutritionPolicy.Calculate", source, StringComparison.Ordinal);
        Assert.DoesNotContain("Math.Round", source, StringComparison.Ordinal);
        Assert.DoesNotContain("CalculateAutoNutrition", source, StringComparison.Ordinal);
    }
}
