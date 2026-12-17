using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class MailRelayIdentityBoundaryTests {
    [Theory]
    [InlineData("store.MarkOutboxPublishedAsync(email, 1, CancellationToken.None)")]
    [InlineData("store.MarkOutboxFailedAsync(email, 1, \"failed\", CancellationToken.None)")]
    [InlineData("store.RenewOutboxClaimAsync(email, 1, CancellationToken.None)")]
    [InlineData("store.MarkSentAsync(outbox, 1, CancellationToken.None)")]
    [InlineData("store.RenewClaimAsync(outbox, 1, CancellationToken.None)")]
    [InlineData("store.MarkOutboxPublishedAsync(Guid.NewGuid(), 1, CancellationToken.None)")]
    public void ActiveQueueAndOutboxRoles_AreNotInterchangeable(string expression) {
        Diagnostic error = Assert.Single(Compile(expression));
        Assert.Equal("CS1503", error.Id);
    }

    [Theory]
    [InlineData("store.MarkOutboxPublishedAsync(outbox, 1, CancellationToken.None)")]
    [InlineData("store.MarkOutboxFailedAsync(outbox, 1, \"failed\", CancellationToken.None)")]
    [InlineData("store.RenewOutboxClaimAsync(outbox, 1, CancellationToken.None)")]
    [InlineData("store.MarkSentAsync(email, 1, CancellationToken.None)")]
    [InlineData("store.RenewClaimAsync(email, 1, CancellationToken.None)")]
    public void CorrectActiveRoles_Compile(string expression) => Assert.Empty(Compile(expression));

    [Theory]
    [InlineData("store.MarkOutboxPublishedAsync(outbox, cancellationToken: CancellationToken.None)")]
    [InlineData("store.MarkOutboxFailedAsync(outbox, error: \"failed\", cancellationToken: CancellationToken.None)")]
    [InlineData("store.RenewOutboxClaimAsync(outbox, cancellationToken: CancellationToken.None)")]
    public void OutboxMutations_RequireTheClaimAttempt(string expression) {
        Diagnostic error = Assert.Single(Compile(expression));
        Assert.Equal("CS7036", error.Id);
    }

    [Fact]
    public void ProviderEventIngestion_HasOnlyTheAtomicEventWriter() {
        string application = Path.Combine(GetServiceDirectory(), "FoodDiary.MailRelay.Application");
        string ingestion = Path.Combine(application, "DeliveryEvents", "Services", "MailRelayDeliveryEventIngestionService.cs");
        ClassDeclarationSyntax service = CSharpSyntaxTree.ParseText(File.ReadAllText(ingestion)).GetRoot()
            .DescendantNodes().OfType<ClassDeclarationSyntax>().Single();
        ParameterSyntax dependency = Assert.Single(service.ParameterList!.Parameters);
        Assert.Equal("IMailRelayDeliveryEventWriter", dependency.Type!.ToString());
        Assert.Empty(service.Members.OfType<ConstructorDeclarationSyntax>());

        string portPath = Path.Combine(application, "Abstractions", "IMailRelayDeliveryEventWriter.cs");
        InterfaceDeclarationSyntax writer = CSharpSyntaxTree.ParseText(File.ReadAllText(portPath)).GetRoot()
            .DescendantNodes().OfType<InterfaceDeclarationSyntax>().Single();
        Assert.Null(writer.BaseList);
        MethodDeclarationSyntax write = Assert.IsType<MethodDeclarationSyntax>(Assert.Single(writer.Members));
        Assert.Equal("RecordDeliveryEventAsync", write.Identifier.ValueText);
        Assert.Equal(["IngestMailEventRequest", "string?", "CancellationToken"],
            write.ParameterList.Parameters.Select(parameter => parameter.Type!.ToString()), StringComparer.Ordinal);
        Assert.All(write.ParameterList.Parameters, parameter => Assert.Null(parameter.Default));
    }

    private static string GetServiceDirectory() {
        DirectoryInfo? directory = new(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "FoodDiary.slnx"))) {
            directory = directory.Parent;
        }
        string root = directory?.FullName ?? throw new DirectoryNotFoundException("Repository root not found.");
        return Path.Combine(root, "Services", "MailRelay");
    }

    private static Diagnostic[] Compile(string expression) {
        string service = GetServiceDirectory();
        string portPath = Path.Combine(service, "FoodDiary.MailRelay.Application", "Abstractions", "IMailRelayQueueStore.cs");
        InterfaceDeclarationSyntax port = CSharpSyntaxTree.ParseText(File.ReadAllText(portPath)).GetRoot()
            .DescendantNodes().OfType<InterfaceDeclarationSyntax>().Single();
        string[] names = ["MarkOutboxPublishedAsync", "MarkOutboxFailedAsync", "RenewOutboxClaimAsync", "MarkSentAsync", "RenewClaimAsync"];
        MethodDeclarationSyntax[] methods = [.. port.Members.OfType<MethodDeclarationSyntax>().Where(method => names.Contains(method.Identifier.ValueText, StringComparer.Ordinal))];
        Assert.Equal(names.Length, methods.Length);
        string portSource = "namespace FoodDiary.MailRelay.Application.Abstractions { public interface IMailRelayQueueStore { "
            + string.Join(Environment.NewLine, methods.Select(method => method.ToString())) + " } }";
        string consumer = $$"""
            using FoodDiary.MailRelay.Domain.Emails;
            using FoodDiary.MailRelay.Application.Abstractions;
            public static class Consumer {
                public static object Invoke(IMailRelayQueueStore store, QueuedEmailId email, MailRelayOutboxId outbox) => {{expression}};
            }
            """;
        SyntaxTree[] trees = [
            CSharpSyntaxTree.ParseText("global using System; global using System.Threading; global using System.Threading.Tasks; global using FoodDiary.MailRelay.Domain.Emails;"),
            CSharpSyntaxTree.ParseText(File.ReadAllText(Path.Combine(service, "FoodDiary.MailRelay.Domain", "Emails", "QueuedEmailId.cs"))),
            CSharpSyntaxTree.ParseText(File.ReadAllText(Path.Combine(service, "FoodDiary.MailRelay.Domain", "Emails", "MailRelayOutboxId.cs"))),
            CSharpSyntaxTree.ParseText(portSource), CSharpSyntaxTree.ParseText(consumer),
        ];
        MetadataReference[] references = [.. ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") ?? string.Empty)
            .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries).Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(path => MetadataReference.CreateFromFile(path))];
        var compilation = CSharpCompilation.Create("MailRelayConsumer", trees, references, new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary));
        return [.. compilation.GetDiagnostics().Where(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error)];
    }
}
