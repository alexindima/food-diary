using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Text;

namespace FoodDiary.Analyzers.Tests;

[ExcludeFromCodeCoverage]
public sealed class RequiresTransactionAnalyzerTests {
    [Theory]
    [InlineData("port.Write();")]
    [InlineData("port?.Write();")]
    [InlineData("new Store().Write();")]
    [InlineData("System.Action write = port.Write;")]
    [InlineData("void Save() => port.Write(); Save();")]
    [InlineData("((IPort)new ExplicitStore()).Write();")]
    public async Task OrdinaryCommandReportsTransactionRequiredByPortAsync(string body) {
        Diagnostic diagnostic = Assert.Single(await AnalyzeAsync(body));
        SourceText source = await diagnostic.Location.SourceTree!.GetTextAsync();
        Assert.Multiple(
            () => Assert.Equal(RequiresTransactionAnalyzer.DiagnosticId, diagnostic.Id),
            () => Assert.Equal("Write", source.ToString(diagnostic.Location.SourceSpan)));
    }

    [Theory]
    [InlineData("IAtomicCommand")]
    [InlineData("IIdempotentAtomicCommand")]
    [InlineData("IRequiresTransaction")]
    public async Task AtomicOrCallerTransactionAllowsPortAsync(string marker) {
        Assert.Empty(await AnalyzeAsync("port.Write();", marker));
    }

    [Theory]
    [InlineData("port.Write(42);")]
    [InlineData("new Store().Write(42);")]
    [InlineData("port.Read();")]
    [InlineData("_ = nameof(port.Write);")]
    [InlineData("new Other.Store().Write();")]
    public async Task UnmarkedOverloadsAndUnrelatedAttributesAreAllowedAsync(string body) {
        Assert.Empty(await AnalyzeAsync(body));
    }

    [Fact]
    public async Task ServicesAndGeneratedCodeAreIgnoredAsync() {
        Assert.Empty(await AnalyzeProbeAsync("public sealed class Service(IPort port) { public void Handle() => port.Write(); }"));
        Assert.Empty(await AnalyzeAsync("port.Write();", path: "Probe.g.cs"));
    }

    [Fact]
    public async Task MultipleRequestsAreCheckedAtTheirOwnEntrypointsAsync() {
        Diagnostic diagnostic = Assert.Single(await AnalyzeProbeAsync("""
            public sealed class Atomic : IAtomicCommand { }
            public sealed class Ordinary { }
            public sealed class Probe(IPort port) : IRequestHandler<Atomic, bool>, IRequestHandler<Ordinary, bool> {
                public bool Handle(Atomic request) { port.Write(); return true; }
                bool IRequestHandler<Ordinary, bool>.Handle(Ordinary request) { port.Write(); return true; }
            }
            """));
        int line = diagnostic.Location.GetLineSpan().StartLinePosition.Line;
        SourceText source = await diagnostic.Location.SourceTree!.GetTextAsync();
        Assert.Contains("Ordinary request", source.Lines[line].ToString(), StringComparison.Ordinal);
    }

    private static Task<ImmutableArray<Diagnostic>> AnalyzeAsync(string body, string marker = "ITransactionalCommand", string path = "Probe.cs") =>
        AnalyzeProbeAsync($$"""
            public sealed class Request : {{marker}} { }
            public sealed class Probe(IPort port) : ICommandHandler<Request, bool> {
                public bool Handle(Request request) {
                    {{body}}
                    return true;
                }
            }
            """, path);

    private static async Task<ImmutableArray<Diagnostic>> AnalyzeProbeAsync(string probe, string path = "Probe.cs") {
        string source = $$"""
            using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
            using FoodDiary.Mediator;

            namespace FoodDiary.Mediator {
                public interface IRequestHandler<T, TResult> { TResult Handle(T request); }
            }
            namespace FoodDiary.Application.Contracts.Common.Abstractions.Messaging {
                public sealed class RequiresTransactionAttribute : System.Attribute { }
                public interface ITransactionalCommand { }
                public interface IAtomicCommand : ITransactionalCommand { }
                public interface IIdempotentAtomicCommand : IAtomicCommand { }
                public interface IRequiresTransaction { }
                public interface ICommandHandler<T, TResult> : IRequestHandler<T, TResult> { }
            }
            namespace Other {
                public sealed class RequiresTransactionAttribute : System.Attribute { }
                public sealed class Store { [RequiresTransaction] public void Write() { } }
            }
            public interface IPort {
                [RequiresTransaction] void Write();
                void Write(int value);
                void Read();
            }
            public sealed class Store : IPort {
                public void Write() { }
                public void Write(int value) { }
                public void Read() { }
            }
            public sealed class ExplicitStore : IPort {
                void IPort.Write() { }
                public void Write(int value) { }
                public void Read() { }
            }
            {{probe}}
            """;
        var compilation = CSharpCompilation.Create("FoodDiary.Modules.Probe.Application",
            [CSharpSyntaxTree.ParseText(source, path: path)], [MetadataReference.CreateFromFile(typeof(object).Assembly.Location)],
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary)
                .WithSpecificDiagnosticOptions(new Dictionary<string, ReportDiagnostic>(StringComparer.Ordinal) {
                    [RequiresTransactionAnalyzer.DiagnosticId] = ReportDiagnostic.Error,
                }));
        Assert.Empty(compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error));
        return await compilation.WithAnalyzers([new RequiresTransactionAnalyzer()]).GetAnalyzerDiagnosticsAsync();
    }
}
