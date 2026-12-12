using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class TestQualityAnalyzerTests {
    private static readonly MetadataReference[] References = [.. ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
        .Split(Path.PathSeparator).Select(path => MetadataReference.CreateFromFile(path))];

    [Theory]
    [InlineData("[Fact] public void A() { Assert.Equal(1, Read()); }",
        "[Fact] public void B() { /* same check */ Assert.Equal(1,Read()); }")]
    [InlineData("[RequiresDatabase] public void A() => Assert.Equal(1, Read());",
        "[RequiresDatabase] public void B() => Assert.Equal(1, Read());")]
    [InlineData("[Theory, InlineData(1)] public void A(int n) => Assert.Equal(n, Read());",
        "[Theory, InlineData(1)] public void B(int n) => Assert.Equal(n, Read());")]
    public async Task ReportsDuplicateOnSecondNameWithFirstAsRelatedLocationAsync(string first, string second) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync(first + "\n" + second));
        Assert.Multiple(
            () => Assert.Equal(TestQualityAnalyzer.DuplicateId, issue.Id),
            () => Assert.Equal("B", Text(issue.Location)),
            () => Assert.Equal("A", Text(Assert.Single(issue.AdditionalLocations))));
    }

    [Theory]
    [InlineData("void A() { }")]
    [InlineData("void A() { return; }")]
    [InlineData("Task A() => Task.CompletedTask;")]
    [InlineData("Task A() { return Task.CompletedTask; }")]
    [InlineData("async Task A() { await Task.CompletedTask; }")]
    [InlineData("async Task A() => await Task.CompletedTask;")]
    public async Task ReportsEmptyTestAsync(string declaration) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync("[Fact] public " + declaration));
        Assert.Equal(TestQualityAnalyzer.EmptyId, issue.Id);
        Assert.Equal("A", Text(issue.Location));
    }

    [Theory]
    [InlineData("Assert.True(true)")]
    [InlineData("Assert.True(userMessage: \"missing check\", condition: true)")]
    [InlineData("Assert.False(false)")]
    [InlineData("Assert.Equal(3, 3)")]
    [InlineData("Assert.Equal(\"same\", \"same\")")]
    [InlineData("Assert.Equal(n, n)")]
    [InlineData("Assert.Same(item, item)")]
    [InlineData("Assert.Equal(local, local)")]
    public async Task ReportsAssertionWithNoIndependentExpectationAsync(string assertion) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync($$"""
            [Theory, InlineData(1)] public void A(int n) {
                var item = new object();
                int local = Read();
                {{assertion}};
            }
            """));
        Assert.Equal(TestQualityAnalyzer.AssertionId, issue.Id);
        Assert.Equal(assertion, Text(issue.Location));
    }

    [Theory]
    [InlineData("[Fact] public void A() => Check(); [Fact] public void B() => Check(); private void Check([CallerMemberName] string name = null) { }")]
    [InlineData("[Fact] public void A() => Check(1 + 1); [Fact] public void B() => Check(1+1); private void Check(int n, [CallerArgumentExpression(\"n\")] string text = null) { }")]
    [InlineData("[Theory, InlineData(1)] public void A(int n) => Assert.Equal(n, Read()); [Theory, InlineData(2)] public void B(int n) => Assert.Equal(n, Read());")]
    [InlineData("[Fact] public void A() => Assert.Equal(1, Read()); [Fact] public void B() => Assert.Equal(2, Read());")]
    [InlineData("[Fact] public void A() => Assert.Equal(Read(), Read());")]
    [InlineData("[Fact] public void A() => Assert.Equal(Current, Current); int Current => Read();")]
    [InlineData("[Fact] public void A() { var custom = new Cases(); Assert.Equal(custom, custom); }")]
    [InlineData("[Fact] public void A() { int value = 1; Assert.Same(value, value); }")]
    [InlineData("[Fact] public void A() => Assert.True(userMessage: \"failure\", condition: Read() > 0);")]
    [InlineData("[Fact] public void A() => Read(); [Fact, Trait(\"area\", \"B\")] public void B() => Read();")]
    [InlineData("partial class Split { [Fact] public void A() => Read(); } partial class Split { [Fact] public void B() => Read(); }")]
    [InlineData("[Fact] public Task A() => CompletedTask; private Task CompletedTask => WaitAsync(); Task WaitAsync() => Task.CompletedTask;")]
    [InlineData("[Fact] public Task A() => WaitAsync(); Task WaitAsync() => Task.CompletedTask;")]
    [InlineData("[Fact] public async Task A() { await WaitAsync(); } Task WaitAsync() => Task.CompletedTask;")]
    [InlineData("[Fact] public void A() => Read();")]
    [InlineData("[Fact] public void A() => Assert.True(false);")]
    [InlineData("[Fact] public void A() => Other.Assert.True(true);")]
    [InlineData("[Other.Fact] public void A() { }")]
    [InlineData("public void A() { } public void B() { }")]
    [InlineData("class Left { [Fact] public void A() => Read(); } class Right { [Fact] public void B() => Read(); }")]
    public async Task PreservesDistinctScenariosAndIndirectChecksAsync(string members) {
        Assert.Empty(await AnalyzeAsync(members));
    }

    [Fact]
    public async Task IgnoresGeneratedTestCodeAsync() {
        Assert.Empty(await AnalyzeAsync("[Fact] public void A() { }", "Cases.g.cs"));
    }

    private static string Text(Location location) => location.SourceTree!.GetText().ToString(location.SourceSpan);

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(string members, string path = "Cases.cs") {
        string source = $$"""
            using System.Threading.Tasks;
            using System.Runtime.CompilerServices;
            using Xunit;
            public sealed class RequiresDatabaseAttribute : FactAttribute { }
            namespace Other {
                public sealed class FactAttribute : System.Attribute { }
                public static class Assert { public static void True(bool b) { } }
            }
            public partial class Cases {
                private static int Read() => 1;
                {{members}}
            }
            """;
        var analyzer = new TestQualityAnalyzer();
        CSharpCompilationOptions options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary)
            .WithSpecificDiagnosticOptions(analyzer.SupportedDiagnostics
                .ToDictionary(rule => rule.Id, _ => ReportDiagnostic.Error, StringComparer.Ordinal));
        var compilation = CSharpCompilation.Create("QualityProbe", [CSharpSyntaxTree.ParseText(source, path: path)], References, options);
        Assert.Empty(compilation.GetDiagnostics().Where(issue => issue.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([analyzer]).GetAnalyzerDiagnosticsAsync().ConfigureAwait(false);
    }
}
