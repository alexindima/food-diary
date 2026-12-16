using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class PatchValueDefaultAnalyzerTests {
    [Theory]
    [InlineData("bool Automatic = true", "")]
    [InlineData("int Count = 0", "public bool CountSpecified { get; set; }")]
    [InlineData("bool Automatic = false", "[JsonIgnore] public int AutomaticSpecified { get; }")]
    public async Task ImplicitResetRequiresPresenceAsync(string field, string marker) {
        Diagnostic diagnostic = Assert.Single(await AnalyzeAsync(field, marker));
        Assert.Equal(PatchValueDefaultAnalyzer.DiagnosticId, diagnostic.Id);
        Assert.Equal(DiagnosticSeverity.Error, diagnostic.Severity);
    }

    [Theory]
    [InlineData("bool? Automatic = null", "")]
    [InlineData("bool Automatic = true", "[JsonIgnore] public bool AutomaticSpecified { get; private set; }")]
    [InlineData("[property: JsonRequired] int Count = 0", "")]
    public async Task ExplicitOrTrackedValuesPassAsync(string field, string marker) {
        Assert.Empty(await AnalyzeAsync(field, marker));
    }

    [Fact]
    public async Task OtherActionsGeneratedSourcesAndDisabledRuleStayCleanAsync() {
        const string field = "int Count = 0";
        Assert.Empty(await AnalyzeAsync(field, "", action: "HttpPost"));
        Assert.Empty(await AnalyzeAsync(field, "", path: "Controller.g.cs"));
        Assert.Empty(await AnalyzeAsync(field, "", enabled: false));
    }

    private static readonly MetadataReference[] References = [.. ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
        .Split(Path.PathSeparator).Select(path => MetadataReference.CreateFromFile(path))];

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(
        string field, string marker, string action = "HttpPatch", bool enabled = true, string path = "Controller.cs") {
        string source = $$"""
            using Microsoft.AspNetCore.Mvc;
            using System.Text.Json.Serialization;
            namespace Microsoft.AspNetCore.Mvc {
                public sealed class HttpPatchAttribute : System.Attribute {}
                public sealed class HttpPostAttribute : System.Attribute {}
                public sealed class FromBodyAttribute : System.Attribute {}
            }
            public sealed record Input({{field}}) { {{marker}} }
            public class Controller {
                [{{action}}]
                public void Update([FromBody] Input request) {}
            }
            """;
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
        if (enabled) {
            options = options.WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic>(StringComparer.Ordinal) {
                [PatchValueDefaultAnalyzer.DiagnosticId] = ReportDiagnostic.Error,
            });
        }

        var compilation = CSharpCompilation.Create("FoodDiary.Modules.Example.Presentation",
            [CSharpSyntaxTree.ParseText(source, path: path)], References, options);
        Assert.Empty(compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([new PatchValueDefaultAnalyzer()]).GetAnalyzerDiagnosticsAsync();
    }
}
