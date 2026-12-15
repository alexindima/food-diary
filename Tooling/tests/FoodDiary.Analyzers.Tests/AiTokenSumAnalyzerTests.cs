using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class AiTokenSumAnalyzerTests {
    [Theory]
    [InlineData("rows.Sum(x => x.InputTokens)")]
    [InlineData("rows.AsEnumerable().Sum(x => x.OutputTokens)")]
    [InlineData("Queryable.Sum(rows, x => x.TotalTokens)")]
    [InlineData("(long)rows.Sum(x => x.InputTokens)")]
    [InlineData("rows.Select(x => x.TotalTokens).Sum()")]
    [InlineData("rows.Select(x => new { usage = x }).Sum(x => x.usage.OutputTokens)")]
    [InlineData("rows.Sum(x => (int?)x.TotalTokens)")]
    [InlineData("rows.Sum(x => x.InputTokens + x.OutputTokens)")]
    [InlineData("rows.SumAsync(x => x.InputTokens)")]
    [InlineData("rows.Select(x => x.TotalTokens).SumAsync()")]
    public async Task NarrowTokenAccumulatorIsRejectedAsync(string expression) {
        Diagnostic diagnostic = Assert.Single(await AnalyzeAsync(expression));
        Assert.Multiple(
            () => Assert.Equal(AiTokenSumAnalyzer.DiagnosticId, diagnostic.Id),
            () => Assert.Equal(DiagnosticSeverity.Error, diagnostic.Severity));
    }

    [Theory]
    [InlineData("rows.Sum(x => (long)x.InputTokens)")]
    [InlineData("rows.Select(x => (long)x.OutputTokens).Sum()")]
    [InlineData("rows.SumAsync(x => (long)x.TotalTokens)")]
    [InlineData("rows.Sum(x => x.TotalTokens > 0 ? 1 : 0)")]
    [InlineData("rows.Where(x => x.TotalTokens > 0).Sum(x => x.Count)")]
    [InlineData("other.Sum(x => x.InputTokens)")]
    [InlineData("Custom.Sum(rows, x => x.InputTokens)")]
    public async Task WideOrUnrelatedAggregatesStayCleanAsync(string expression) {
        Assert.Empty(await AnalyzeAsync(expression));
    }

    [Fact]
    public async Task SkipGeneratedFilesAndLeaveActivationToEditorConfigAsync() {
        const string narrow = "rows.Sum(x => x.InputTokens)";
        Assert.Empty(await AnalyzeAsync(narrow, enabled: false));
        Assert.Empty(await AnalyzeAsync(narrow, path: "Usage.g.cs"));
    }

    private static readonly MetadataReference[] References = [.. ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
        .Split(Path.PathSeparator).Select(path => MetadataReference.CreateFromFile(path))];

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(string expression, bool enabled = true, string path = "Usage.cs") {
        string source = $$"""
            using System;
            using System.Linq;
            using System.Linq.Expressions;
            using System.Threading.Tasks;
            using FoodDiary.Modules.Ai.Domain.Entities;
            using Microsoft.EntityFrameworkCore;
            namespace FoodDiary.Modules.Ai.Domain.Entities {
                public record AiUsage(int InputTokens, int OutputTokens, int TotalTokens, int Count);
            }
            namespace Microsoft.EntityFrameworkCore {
                public static class EntityFrameworkQueryableExtensions {
                    public static Task<int> SumAsync<T>(this IQueryable<T> source, Expression<Func<T, int>> selector) => null;
                    public static Task<long> SumAsync<T>(this IQueryable<T> source, Expression<Func<T, long>> selector) => null;
                    public static Task<int> SumAsync(this IQueryable<int> source) => null;
                }
            }
            public record Other(int InputTokens);
            public static class Custom {
                public static int Sum(IQueryable<AiUsage> source, Func<AiUsage, int> selector) => 0;
            }
            public class Report {
                public object Aggregate(IQueryable<AiUsage> rows, IQueryable<Other> other) => {{expression}};
            }
            """;
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
        if (enabled) {
            options = options.WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic>(StringComparer.Ordinal) {
                [AiTokenSumAnalyzer.DiagnosticId] = ReportDiagnostic.Error,
            });
        }

        var compilation = CSharpCompilation.Create("FoodDiary.ReadModel.Composition",
            [CSharpSyntaxTree.ParseText(source, path: path)], References, options);
        Assert.Empty(compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([new AiTokenSumAnalyzer()]).GetAnalyzerDiagnosticsAsync();
    }
}
