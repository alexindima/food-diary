using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using System.Globalization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
internal static class QueryReadBoundaryScanner {
    public static string[] FindViolations(IEnumerable<(string Path, string Source)> sources) {
        SyntaxTree[] trees = [.. sources.Select(source => CSharpSyntaxTree.ParseText(source.Source, path: source.Path))];
        MetadataReference[] references = [.. Directory.GetFiles(AppContext.BaseDirectory, "*.dll")
            .Concat(((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") ?? string.Empty).Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            .Distinct(StringComparer.OrdinalIgnoreCase).Select(path => MetadataReference.CreateFromFile(path))];
        var compilation = CSharpCompilation.Create("QueryBoundaryReview", trees.Append(CSharpSyntaxTree.ParseText(
            "global using System; global using System.Collections.Generic; global using System.Linq; global using System.Threading; global using System.Threading.Tasks;")), references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, metadataImportOptions: MetadataImportOptions.All));
        INamedTypeSymbol marker = compilation.GetTypeByMetadataName(typeof(IWriteCapability).FullName!)
            ?? throw new InvalidOperationException("The query scan requires the application write marker.");
        var violations = new SortedSet<string>(StringComparer.Ordinal);
        foreach (SyntaxTree tree in trees) {
            SemanticModel model = compilation.GetSemanticModel(tree, ignoreAccessibility: true);
            foreach (SyntaxNode node in tree.GetRoot().DescendantNodes().Where(node => node is InvocationExpressionSyntax or TypeSyntax)) {
                ITypeSymbol? type = model.GetTypeInfo(node).Type;
                if (ContainsWriteCapability(type, marker)) {
                    violations.Add($"{tree.FilePath}:{(tree.GetLineSpan(node.Span).StartLinePosition.Line + 1).ToString(CultureInfo.InvariantCulture)}: query uses write capability {type}");
                }
                if (node is InvocationExpressionSyntax invocation &&
                    model.GetSymbolInfo(invocation).Symbol is IMethodSymbol { Name: nameof(IUnitOfWork.SaveChangesAsync) } method &&
                    string.Equals(method.ContainingType.ToDisplayString(), typeof(IUnitOfWork).FullName, StringComparison.Ordinal) &&
                    !HasReviewedCommit(model.GetEnclosingSymbol(node.SpanStart)?.ContainingType)) {
                    violations.Add($"{tree.FilePath}:{(tree.GetLineSpan(node.Span).StartLinePosition.Line + 1).ToString(CultureInfo.InvariantCulture)}: query directly commits changes");
                }
                if (ContainsEntity(type)) {
                    violations.Add($"{tree.FilePath}:{(tree.GetLineSpan(node.Span).StartLinePosition.Line + 1).ToString(CultureInfo.InvariantCulture)}: query uses aggregate {type}");
                }
            }
        }
        return [.. violations];
    }

    // Access auditing and public catalog cache population are the two reviewed query-side commits.
    private static bool HasReviewedCommit(INamedTypeSymbol? owner) => owner?.ToDisplayString() is
        "FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard.GetDietologistClientDashboardQueryHandler" or
        "FoodDiary.Modules.OpenFoodFacts.Application.Queries.SearchProducts.SearchOpenFoodFactsQueryHandler";

    private static bool ContainsWriteCapability(ITypeSymbol? type, INamedTypeSymbol marker) => type switch {
        IArrayTypeSymbol array => ContainsWriteCapability(array.ElementType, marker),
        INamedTypeSymbol named => SymbolEqualityComparer.Default.Equals(named, marker)
            || named.AllInterfaces.Contains(marker, SymbolEqualityComparer.Default)
            || named.TypeArguments.Any(argument => ContainsWriteCapability(argument, marker)),
        _ => false,
    };

    private static bool ContainsEntity(ITypeSymbol? type) => type switch {
        IArrayTypeSymbol array => ContainsEntity(array.ElementType),
        INamedTypeSymbol named => named.ContainingNamespace.ToDisplayString().Split('.') is
            ["FoodDiary", "Domain", "Entities", ..] or ["FoodDiary", "Modules", _, "Domain", "Entities", ..]
            || named.TypeArguments.Any(ContainsEntity),
        _ => false,
    };
}
