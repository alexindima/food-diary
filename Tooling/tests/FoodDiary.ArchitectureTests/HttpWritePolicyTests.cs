using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class HttpWritePolicyTests {
    // Remove entries when migrated. A cached response alone cannot replay a committed write after cache loss.
    private static readonly string[] PendingReceipts = [
        "AdminAchievementDefinitionsController.Create",
        "AdminLessonsController.Create",
        "AdminMealPlansController.Create",
        "AdminUserCreationController.CreateUser (no key filter)",
        "ContentReportsController.Create",
        "DietologistClientTasksController.CreateTask",
        "DietologistClientsController.CreateRecommendation",
        "HydrationEntriesController.Create",
        "MealPlansController.Adopt",
        "MealPlansController.GenerateShoppingList",
        "ProductsController.Create",
        "RecipeCommentsController.Create",
        "RecipesController.Create",
        "RecommendationTemplatesController.Create",
        "RecommendationsController.CreateComment",
        "ShoppingListsController.Create",
        "WaistEntriesController.Create",
        "WeightEntriesController.Create",
    ];

    [Fact]
    public void CreatedActions_ForwardAuthenticatedOperationOrMatchRemainingLegacyActions() {
        string[] roots = [
            ArchitectureTestPaths.FromRoot("FoodDiary.Presentation.Api"),
            .. Directory.GetDirectories(ArchitectureTestPaths.FromRoot("Modules"))
                .Select(module => Path.Combine(module, "Presentation")).Where(Directory.Exists),
        ];
        MethodDeclarationSyntax[] actions = [.. SourceScanner.SourceFiles(roots)
            .SelectMany(path => CreatedActions(File.ReadAllText(path)))];
        Assert.NotEmpty(actions);
        string[] actual = [.. actions.Select(MissingReplay).OfType<string>().Order(StringComparer.Ordinal)];
        Assert.Equal(PendingReceipts, actual);
    }

    [Theory]
    [InlineData("", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create (no key filter)")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor)", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, other) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(other) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", "ProbeController.Create")]
    [InlineData("[EnableIdempotency]", "request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }", null)]
    public void HandleCreated_ChecksFilterAndOperationOnTheDispatchedRequest(string filter, string request, string? expected) {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions($$"""
            class ProbeController {
                [HttpPost] {{filter}}
                public object Create([FromCurrentUser] Guid actor, Guid other) => HandleCreated({{request}}, Map);
            }
            """));
        Assert.Equal(expected, MissingReplay(action));
    }

    [Fact]
    public void NonPostAction_CannotRelyOnThePostOnlyIdempotencyFilter() {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions("""
            class ProbeController {
                [HttpPut] [EnableIdempotency]
                public object Create([FromCurrentUser] Guid actor) => HandleCreated(
                    request.ToCommand(actor) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, actor) }, Map);
            }
            """));
        Assert.Equal("ProbeController.Create (outside POST filter)", MissingReplay(action));
    }

    [Theory]
    [InlineData("[ProducesResponseType<Model>(StatusCodes.Status201Created)]")]
    [InlineData("[ProducesResponseType(typeof(Model), 201)]")]
    public void CreatedStatus_IsDiscoveredWithoutHandleCreated(string response) {
        MethodDeclarationSyntax action = Assert.Single(CreatedActions($$"""
            class ProbeController {
                [HttpPost] {{response}} [EnableIdempotency]
                public object Create() => Dispatch();
                [HttpPost] public object Update() => Ok();
            }
            """));
        Assert.Equal("ProbeController.Create", MissingReplay(action));
    }

    private static IEnumerable<MethodDeclarationSyntax> CreatedActions(string source) =>
        CSharpSyntaxTree.ParseText(source).GetRoot().DescendantNodes().OfType<ClassDeclarationSyntax>()
            .Where(type => type.Identifier.ValueText.EndsWith("Controller", StringComparison.Ordinal)
                || HasAttribute(type.AttributeLists, "ApiController"))
            .SelectMany(type => type.Members.OfType<MethodDeclarationSyntax>())
            .Where(method => method.Modifiers.Any(SyntaxKind.PublicKeyword) && !method.Modifiers.Any(SyntaxKind.StaticKeyword)
                && !HasAttribute(method.AttributeLists, "NonAction"))
            .Where(method => method.AttributeLists.SelectMany(list => list.Attributes).Any(attribute =>
                NameOf(attribute.Name) is "ProducesResponseType" or "ProducesResponseTypeAttribute"
                && attribute.ArgumentList?.Arguments.Any(arg => arg.Expression is LiteralExpressionSyntax { Token.Value: 201 }
                    || NameOf(arg.Expression) is "Status201Created") == true)
                || CreationCalls(method).Any());

    private static IEnumerable<InvocationExpressionSyntax> CreationCalls(MethodDeclarationSyntax method) =>
        method.DescendantNodes().OfType<InvocationExpressionSyntax>()
            .Where(call => NameOf(call.Expression) is "HandleCreated" or "Created" or "CreatedAtAction" or "CreatedAtRoute");

    private static string? MissingReplay(MethodDeclarationSyntax action) {
        string name = $"{((ClassDeclarationSyntax)action.Parent!).Identifier.ValueText}.{action.Identifier.ValueText}";
        if (!HasAttribute(action.AttributeLists, "HttpPost")) {
            return name + " (outside POST filter)";
        }
        if (!HasAttribute(action.AttributeLists, "EnableIdempotency")) {
            return name + " (no key filter)";
        }
        ParameterSyntax? actor = action.ParameterList.Parameters.FirstOrDefault(parameter => HasAttribute(parameter.AttributeLists, "FromCurrentUser"));
        InvocationExpressionSyntax[] calls = [.. CreationCalls(action)];
        if (actor is null || calls.Length == 0) {
            return name;
        }
        ExpressionSyntax operation = SyntaxFactory.ParseExpression(
            $"IdempotencyRequestContext.GetAtomicOperation(HttpContext, {actor.Identifier.Text})");
        return calls.All(call => NameOf(call.Expression) is "HandleCreated"
            && call.ArgumentList.Arguments.FirstOrDefault()?.Expression is WithExpressionSyntax { Expression: InvocationExpressionSyntax mapping } command
            && mapping.ArgumentList.Arguments.Any(arg => arg.Expression is IdentifierNameSyntax id
                && id.Identifier.ValueText.Equals(actor.Identifier.ValueText, StringComparison.Ordinal))
            && command.Initializer.Expressions.OfType<AssignmentExpressionSyntax>().Any(assignment =>
                NameOf(assignment.Left) is "Operation" && SyntaxFactory.AreEquivalent(operation, assignment.Right))) ? null : name;
    }

    private static bool HasAttribute(SyntaxList<AttributeListSyntax> lists, string name) =>
        lists.SelectMany(list => list.Attributes).Any(attribute => NameOf(attribute.Name).Equals(name, StringComparison.Ordinal)
            || NameOf(attribute.Name).Equals(name + "Attribute", StringComparison.Ordinal));

    private static string NameOf(ExpressionSyntax expression) => expression switch {
        SimpleNameSyntax name => name.Identifier.ValueText,
        MemberAccessExpressionSyntax access => access.Name.Identifier.ValueText,
        QualifiedNameSyntax qualified => qualified.Right.Identifier.ValueText,
        _ => string.Empty,
    };
}
