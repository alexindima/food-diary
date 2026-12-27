using FoodDiary.Modules.Images.Application.Abstractions.Common;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ImageStorageTransactionBoundaryTests {
    [Theory]
    [InlineData("Products", "UpdateProduct")]
    [InlineData("Products", "DeleteProduct")]
    [InlineData("Recipes", "UpdateRecipe")]
    [InlineData("Recipes", "DeleteRecipe")]
    public void GalleryCleanup_ChecksDatabaseUsageAfterFlushingTheDetach(string module, string command) {
        string path = ArchitectureTestPaths.FromRoot("Modules", module, "Application", "Commands", command, command + "CommandHandler.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
        InvocationExpressionSyntax[] calls = [.. root.DescendantNodes().OfType<InvocationExpressionSyntax>()];
        InvocationExpressionSyntax flush = Assert.Single(calls, call =>
            call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "FlushImageReferencesAsync" });
        InvocationExpressionSyntax cleanup = Assert.Single(calls, call =>
            call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "DeleteIfUnusedAsync" or "DeleteUnusedAsync" });
        string expected = module is "Recipes" ? "DeleteUnusedAsync" : "DeleteIfUnusedAsync";
        Assert.Equal(expected, Assert.IsType<MemberAccessExpressionSyntax>(cleanup.Expression).Name.Identifier.ValueText);
        Assert.IsType<AwaitExpressionSyntax>(flush.Parent);
        Assert.IsType<AwaitExpressionSyntax>(cleanup.Parent);
        Assert.Same(flush.FirstAncestorOrSelf<MethodDeclarationSyntax>(), cleanup.FirstAncestorOrSelf<MethodDeclarationSyntax>());
        Assert.True(flush.Span.End < cleanup.Span.Start);
    }

    [Fact]
    public void BatchCleanup_StagesOnlyAssetsExcludedByTheDatabaseUsageCheck() {
        string path = ArchitectureTestPaths.FromRoot("Modules", "Images", "Application", "Services", "ImageAssetCleanupService.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
        MethodDeclarationSyntax batch = Assert.Single(root.DescendantNodes().OfType<MethodDeclarationSyntax>(),
            static method => method.Identifier.ValueText is "DeleteUnusedAsync");
        InvocationExpressionSyntax[] calls = [.. batch.DescendantNodes().OfType<InvocationExpressionSyntax>()];
        InvocationExpressionSyntax usage = Assert.Single(calls, static call =>
            call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "GetInUseIdsAsync" });
        InvocationExpressionSyntax stage = Assert.Single(calls, static call =>
            call.Expression is IdentifierNameSyntax { Identifier.ValueText: "StageDeleteAsync" });
        Assert.IsType<AwaitExpressionSyntax>(usage.Parent);
        Assert.IsType<AwaitExpressionSyntax>(stage.Parent);
        Assert.True(usage.Span.End < stage.Span.Start);
        VariableDeclaratorSyntax usedIds = Assert.Single(usage.Ancestors().OfType<VariableDeclaratorSyntax>());
        IfStatementSyntax guard = Assert.Single(stage.Ancestors().OfType<IfStatementSyntax>());
        Assert.True(guard.Statement.Span.Contains(stage.Span));
        PrefixUnaryExpressionSyntax negation = Assert.IsType<PrefixUnaryExpressionSyntax>(guard.Condition);
        Assert.True(negation.IsKind(SyntaxKind.LogicalNotExpression));
        InvocationExpressionSyntax contains = Assert.IsType<InvocationExpressionSyntax>(negation.Operand);
        MemberAccessExpressionSyntax member = Assert.IsType<MemberAccessExpressionSyntax>(contains.Expression);
        Assert.Equal(usedIds.Identifier.ValueText, member.Expression.ToString());
        Assert.Equal("Contains", member.Name.Identifier.ValueText);
        Assert.Equal(stage.ArgumentList.Arguments[0].Expression.ToString() + ".Id", Assert.Single(contains.ArgumentList.Arguments).Expression.ToString());
    }

    [Fact]
    public void ImageDeletes_LockBeforeDelegatingToTheFrameworkSave() {
        string path = ArchitectureTestPaths.FromRoot("Modules", "Images", "Infrastructure", "Persistence", "ImagesDbContext.cs");
        CompilationUnitSyntax root = CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetCompilationUnitRoot();
        InvocationExpressionSyntax save = Assert.Single(root.DescendantNodes().OfType<InvocationExpressionSyntax>(),
            static call => call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "SaveChangesAsync" }
                or IdentifierNameSyntax { Identifier.ValueText: "SaveChangesAsync" });
        Assert.Equal("base.SaveChangesAsync", save.Expression.ToString());
        MethodDeclarationSyntax method = Assert.Single(save.Ancestors().OfType<MethodDeclarationSyntax>());
        Assert.Equal("SaveChangesAsync", method.Identifier.ValueText);
        Assert.Contains(method.Modifiers, static modifier => modifier.IsKind(SyntaxKind.OverrideKeyword));
        Assert.Contains(method.DescendantNodes().OfType<InvocationExpressionSyntax>(),
            call => call.SpanStart < save.SpanStart && call.Expression.ToString() is "LockForMutationAsync");
    }

    [Fact]
    public void RetriableImageFinalizers_CannotReachStorageThroughLocalHelpers() {
        SyntaxTree[] trees = [.. ModuleSourceCatalog.ApplicationFiles(ModuleSourceCatalog.ApplicationRoot("Images"))
            .Select(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path), path: path))];
        IReadOnlyList<(string Path, bool Unsafe)> callbacks = Inspect(trees);
        Assert.NotEmpty(callbacks);
        Assert.All(callbacks, callback => Assert.False(callback.Unsafe,
            $"{callback.Path}: storage calls belong in the once-only lease, outside the retryable database callback."));
    }

    [Fact]
    public void GuardRejectsDirectStorageAndMethodGroupsButAllowsTheSessionLease() {
        const string source = """
            using FoodDiary.Modules.Images.Application.Abstractions.Common;
            using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
            using FoodDiary.Modules.Images.Domain.ValueObjects;
            using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
            class Probe(IImageConfirmationTransactionRunner runner, IImageStorageService store, ObjectStorageKey key) {
                Task<ImageObjectValidationResult> Write(CancellationToken token) => store.PromotePrivateImageAsync(key, token);
                void Run(ImageAssetId id, UserId owner) {
                    runner.ExecuteSerializedAsync(id, token => store.ConfirmUploadedObjectAsync(key, token));
                    runner.ExecuteSerializedAsync(id, Write);
                    runner.ExecuteSerializedAsync(id, token => Write(token));
                    Func<CancellationToken, Task<ImageObjectValidationResult>> alias = Write;
                    runner.ExecuteSerializedAsync(id, alias);
                    runner.ExecuteSerializedAsync(id, token => Task.FromResult(true));
                    runner.WithStorageLeaseAsync(id, owner, Write);
                }
            }
            """;
        Assert.Equal([true, true, true, true, false], Inspect([CSharpSyntaxTree.ParseText(source)]).Select(item => item.Unsafe));
    }

    private static List<(string Path, bool Unsafe)> Inspect(SyntaxTree[] trees) {
        CSharpCompilation compilation = ArchitectureSourceCompilation.Create(trees);
        var callbacks = new List<(string Path, bool Unsafe)>();
        foreach (SyntaxTree tree in trees) {
            SemanticModel model = compilation.GetSemanticModel(tree);
            foreach (InvocationExpressionSyntax invocation in tree.GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>()) {
                if (model.GetSymbolInfo(invocation).Symbol is not IMethodSymbol method ||
                    !string.Equals(method.Name, nameof(IImageConfirmationTransactionRunner.ExecuteSerializedAsync), StringComparison.Ordinal) ||
                    !string.Equals(method.ContainingType.ToDisplayString(), typeof(IImageConfirmationTransactionRunner).FullName, StringComparison.Ordinal)) {
                    continue;
                }

                ArgumentSyntax callback = invocation.ArgumentList.Arguments.Single(argument =>
                    model.GetOperation(argument) is IArgumentOperation { Parameter.Ordinal: 1 });
                callbacks.Add((tree.FilePath, UsesStorage(compilation, callback.Expression, [])));
            }
        }
        return callbacks;
    }

    private static bool UsesStorage(CSharpCompilation compilation, SyntaxNode body, HashSet<SyntaxNode> visited) {
        if (!visited.Add(body)) {
            return false;
        }
        SemanticModel model = compilation.GetSemanticModel(body.SyntaxTree);
        foreach (SimpleNameSyntax name in body.DescendantNodesAndSelf().OfType<SimpleNameSyntax>()) {
            if (string.Equals(model.GetTypeInfo(name).Type?.ToDisplayString(), typeof(IImageStorageService).FullName, StringComparison.Ordinal)) {
                return true;
            }
            ISymbol? symbol = model.GetSymbolInfo(name).Symbol;
            if (symbol is IMethodSymbol or ILocalSymbol &&
                symbol.DeclaringSyntaxReferences.Any(reference => UsesStorage(compilation, reference.GetSyntax(), visited))) {
                return true;
            }
        }
        return false;
    }
}
