using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class CapitalizationAfterDigitAnalyzerTests {
    [Theory]
    [InlineData("class C { public long Over10s { get; set; } }", "Over10s", "Over10S")]
    [InlineData("class C { public long Версия2счётчик { get; } }", "Версия2счётчик", "Версия2Счётчик")]
    [InlineData("record C(long Over10s);", "Over10s", "Over10S")]
    [InlineData("interface I { int Over10s { get; } } class C : I { public int Over10s => 1; }", "Over10s", "Over10S")]
    [InlineData("interface I { int Over10s { get; } } class C : I { int I.Over10s => 1; }", "Over10s", "Over10S")]
    [InlineData("class B { public virtual int Over10s => 1; } class C : B { public override int Over10s => 2; }", "Over10s", "Over10S")]
    [InlineData("class C { bool M() { bool e2eSpec = true; return e2eSpec; } }", "e2eSpec", "e2ESpec")]
    [InlineData("class C { void M() { int ok = 0, v2alpha3beta = ok; } }", "v2alpha3beta", "v2Alpha3Beta")]
    [InlineData("class C { void M() { int.TryParse(\"1\", out var v2count); } }", "v2count", "v2Count")]
    [InlineData("class C { bool M(object o) => o is int v2count && v2count > 0; }", "v2count", "v2Count")]
    [InlineData("class C { void M() { var (v2count, _) = (1, 2); } }", "v2count", "v2Count")]
    [InlineData("class C { void M() { foreach (var v2item in new[] { 1 }) { } } }", "v2item", "v2Item")]
    [InlineData("class C { void M() { try { } catch (System.Exception v2error) { } } }", "v2error", "v2Error")]
    public async Task ReportsOnceOnDeclarationWithCorrectedNameAsync(string source, string name, string suggestion) {
        Diagnostic diagnostic = Assert.Single(await AnalyzeAsync(source));

        Assert.Multiple(
            () => Assert.Equal("FD0044", diagnostic.Id),
            () => Assert.Equal(DiagnosticSeverity.Error, diagnostic.Severity),
            () => Assert.Equal(source.IndexOf(name, StringComparison.Ordinal), diagnostic.Location.SourceSpan.Start),
            () => Assert.Equal(name.Length, diagnostic.Location.SourceSpan.Length),
            () => Assert.Contains(suggestion, diagnostic.GetMessage(), StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("class C { public long CallsOver10Seconds { get; } public long Over10S => 1; }")]
    [InlineData("class C { void M() { int p95Index = 1, top10 = 2; bool e2ESpec = true, isEndToEndSpec = false; } }")]
    [InlineData("class C { string M(string p256dh) => p256dh; string N() => M(p256dh: \"key\"); }")]
    [InlineData("class C { string _v2data = \"over10s\"; object M() => new { over10s = _v2data }; }")]
    public async Task AcceptsValidNamesAndUnrelatedSyntaxAsync(string source) {
        Assert.Empty(await AnalyzeAsync(source));
    }

    [Fact]
    public async Task OmitsSuggestionWhenAnUppercaseEquivalentIsUnavailableAsync() {
        Diagnostic diagnostic = Assert.Single(await AnalyzeAsync("class C { int V2ß { get; } }"));
        Assert.Equal("Capitalize letters immediately after digits in 'V2ß'", diagnostic.GetMessage());
    }

    [Fact]
    public async Task SkipsGeneratedCodeAsync() {
        Assert.Empty(await AnalyzeAsync("class C { int Over10s { get; } void M() { bool e2eSpec = true; } }", path: "Test.g.cs"));
    }

    [Fact]
    public async Task DisabledByDefaultAsync() {
        Assert.Empty(await AnalyzeAsync("class C { int Over10s { get; } }", enabled: false));
    }

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(string source, string path = "Test.cs", bool enabled = true) {
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
        if (enabled) {
            options = options.WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic>(StringComparer.Ordinal) {
                [CapitalizationAfterDigitAnalyzer.DiagnosticId] = ReportDiagnostic.Error,
            });
        }

        var compilation = CSharpCompilation.Create("AnalyzerTest",
            [CSharpSyntaxTree.ParseText(source, path: path)],
            [MetadataReference.CreateFromFile(typeof(object).Assembly.Location)], options);
        Assert.Empty(compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([new CapitalizationAfterDigitAnalyzer()]).GetAnalyzerDiagnosticsAsync();
    }
}
