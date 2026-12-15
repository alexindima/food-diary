using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class WritePreconditionAnalyzerTests {
    [Theory]
    [InlineData("[FromQuery] int expectedVersion")]
    [InlineData("[FromQuery, BindRequired] int? expectedVersion")]
    [InlineData("[FromQuery, BindRequired] string? expectedVersion")]
    [InlineData("[FromQuery, BindRequired] int expectedVersion = 0")]
    [InlineData("[FromQuery, BindRequired, System.Runtime.InteropServices.Optional] int expectedVersion")]
    [InlineData("[FromQuery, Other.BindRequired] int expectedVersion")]
    public async Task OptionalPreconditionsAreReportedAtTheParameterAsync(string declaration) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync(
            $"[HttpPut] public object Edit({declaration}) => HandleOk(new EditCommand(expectedVersion));"));
        Assert.Equal(WritePreconditionAnalyzer.DiagnosticId, issue.Id);
        Assert.Equal("expectedVersion", (await issue.Location.SourceTree!.GetTextAsync()).ToString(issue.Location.SourceSpan));
    }

    [Theory]
    [InlineData("return HandleOk(new EditCommand(0));")]
    [InlineData("Log(expectedVersion); return HandleOk(new EditCommand(0));")]
    [InlineData("return expectedVersion;")]
    [InlineData("return HandleOk(new EditCommand(nameof(expectedVersion)));")]
    [InlineData("return HandleOk(new EditCommand(0), expectedVersion);")]
    [InlineData("var abandoned = new EditCommand(expectedVersion); return Send(new EditCommand(0));")]
    [InlineData("var command = new EditCommand(expectedVersion); command = new EditCommand(0); return Send(command);")]
    [InlineData("expectedVersion = 0; return Send(new EditCommand(expectedVersion));")]
    [InlineData("var revision = expectedVersion; revision = 0; return Send(new EditCommand(revision));")]
    [InlineData("if (expectedVersion > 0) return Send(new EditCommand(expectedVersion)); return Send(new EditCommand(0));")]
    [InlineData("return Send(expectedVersion > 0 ? new EditCommand(expectedVersion) : new EditCommand(0));")]
    public async Task DiscardedQueryValuesAreReportedAsync(string body) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync(
            $"[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) {{ {body} }}"));
        Assert.Equal(WritePreconditionAnalyzer.DiagnosticId, issue.Id);
    }

    [Theory]
    [InlineData("[FromQuery] string? expectedAgreementVersion", "expectedAgreementVersion")]
    [InlineData("[FromQuery, BindRequired] string expectedAgreementVersion", "null")]
    public async Task PostTransitionsMustForwardRequiredPreconditionsAsync(string parameter, string value) {
        Diagnostic issue = Assert.Single(await AnalyzeAsync(
            $"[HttpPost] public object Cancel({parameter}) => HandleOk(new EditCommand({value}));"));
        Assert.Equal(WritePreconditionAnalyzer.DiagnosticId, issue.Id);
    }

    [Fact]
    public async Task QueryNameAliasesAndEveryPreconditionAreInspectedAsync() {
        Diagnostic issue = Assert.Single(await AnalyzeAsync("""
            [HttpPut] public object Edit([FromQuery, BindRequired] int expectedId,
                [FromQuery(Name = "expectedRevision"), BindRequired] int revision) =>
                HandleOk(this.ToCommand(expectedId, 0));
            """));
        Assert.Equal("revision", (await issue.Location.SourceTree!.GetTextAsync()).ToString(issue.Location.SourceSpan));
    }

    [Theory]
    [InlineData("[HttpPut] public object Edit([FromQuery, BindRequired] int expectedVersion) => HandleOk(new EditCommand(expectedVersion));")]
    [InlineData("[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) { var command = new EditCommand(expectedVersion); return Send(command); }")]
    [InlineData("[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) { var version = expectedVersion; return HandleOk(new EditCommand(version)); }")]
    [InlineData("[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) { var version = expectedVersion; expectedVersion = 0; return Send(new EditCommand(version)); }")]
    [InlineData("[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) { var command = new EditCommand(0); command = new EditCommand(expectedVersion); return Send(command); }")]
    [InlineData("[Patch] public object Edit([FromQuery, BindRequired] int expectedVersion) => HandleOk(response: null, request: new EditCommand(expectedVersion));")]
    [InlineData("[HttpPut] public object Edit([FromQuery, BindRequired] int expectedId, [FromQuery, BindRequired] int expectedRevision) => HandleOk(this.ToCommand(expectedId, expectedRevision));")]
    [InlineData("[HttpPut] public object Edit([FromQuery, BindRequired] int expectedVersion) => new EditCommand(expectedVersion);")]
    [InlineData("[HttpPut] public object Edit([FromQuery] string? note = null) => HandleOk(new EditCommand(note));")]
    [InlineData("[HttpPost] public object Edit([FromQuery, BindRequired] string expectedAgreementVersion) => HandleOk(new EditCommand(expectedAgreementVersion));")]
    [InlineData("[HttpPost] public object Edit([FromQuery] string? note = null) => HandleOk(new EditCommand(note));")]
    [InlineData("[HttpPut, NonAction] public object Edit([FromQuery] int? expectedVersion) => HandleOk(new EditCommand(0));")]
    [InlineData("[HttpPut] public object Edit([Other.FromQuery] int? expectedVersion) => HandleOk(new EditCommand(0));")]
    [InlineData("[Other.HttpPut] public object Edit([FromQuery] int? expectedVersion) => HandleOk(new EditCommand(0));")]
    public async Task ValidWritesAndUnrelatedMethodsAreAllowedAsync(string method) {
        Assert.Empty(await AnalyzeAsync(method));
    }

    [Fact]
    public async Task GeneratedCodeAndDisabledRuleAreIgnoredAsync() {
        const string method = "[HttpPut] public object Edit([FromQuery] int? expectedVersion) => HandleOk(new EditCommand(0));";
        Assert.Empty(await AnalyzeAsync(method, path: "Probe.g.cs"));
        Assert.Empty(await AnalyzeAsync(method, enabled: false));
    }

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeAsync(string method, string path = "Probe.cs", bool enabled = true) {
        string source = $$"""
            #nullable enable
            using Microsoft.AspNetCore.Mvc;
            using Microsoft.AspNetCore.Mvc.ModelBinding;
            using Patch = Microsoft.AspNetCore.Mvc.HttpPatchAttribute;
            namespace Microsoft.AspNetCore.Mvc {
                public class HttpPutAttribute : System.Attribute { }
                public class HttpPatchAttribute : System.Attribute { }
                public class HttpPostAttribute : System.Attribute { }
                public class NonActionAttribute : System.Attribute { }
                public class FromQueryAttribute : System.Attribute { public string? Name { get; set; } }
                namespace ModelBinding { public class BindRequiredAttribute : System.Attribute { } }
            }
            namespace Other {
                public class FromQueryAttribute : System.Attribute { }
                public class HttpPutAttribute : System.Attribute { }
                public class BindRequiredAttribute : System.Attribute { }
            }
            public record EditCommand(object? Value, int Revision = 0);
            public static class Maps {
                public static EditCommand ToCommand(this ProbeController controller, int id, int revision) => new(id, revision);
            }
            public sealed class ProbeController {
                private static object HandleOk(object request, object? response = null) => request;
                private static object Send(object command) => command;
                private static void Log(object value) { }
                {{method}}
            }
            """;
        var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
        if (enabled) {
            options = options.WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic>(StringComparer.Ordinal) {
                [WritePreconditionAnalyzer.DiagnosticId] = ReportDiagnostic.Error,
            });
        }
        var compilation = CSharpCompilation.Create("FoodDiary.Modules.Probe.Presentation",
            [CSharpSyntaxTree.ParseText(source, path: path)], [MetadataReference.CreateFromFile(typeof(object).Assembly.Location)], options);
        Assert.Empty(compilation.GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([new WritePreconditionAnalyzer()]).GetAnalyzerDiagnosticsAsync();
    }
}
