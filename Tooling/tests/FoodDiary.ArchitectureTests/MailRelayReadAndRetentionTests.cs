using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class MailRelayReadAndRetentionTests {
    [Fact]
    public void MultiResultReads_UseOneReadOnlySnapshotWhileWritersCanSeeConcurrentCommits() {
        MethodDeclarationSyntax[] methods = [.. ReadServices().SelectMany(root => root.DescendantNodes().OfType<MethodDeclarationSyntax>())];
        MethodDeclarationSyntax[] readers = [.. methods.Where(method => Calls(method, "NextResultAsync"))];
        Assert.NotEmpty(readers);
        Assert.All(readers, method => {
            Assert.True(Calls(method, "QueryPageAsync"), $"{method.Identifier} needs one snapshot for all result sets.");
            Assert.False(Calls(method, "QueryAsync"));
        });

        MethodDeclarationSyntax page = Assert.Single(methods, method => method.Identifier.ValueText is "QueryPageAsync");
        Assert.Contains(page.DescendantNodes().OfType<MemberAccessExpressionSyntax>(),
            member => member.Name.Identifier.ValueText is "RepeatableRead");
        Assert.Contains("set transaction read only", page.ToString(), StringComparison.OrdinalIgnoreCase);
        Assert.True(Calls(page, "QueryInTransactionAsync"));
        MethodDeclarationSyntax write = Assert.Single(methods, method => method.Identifier.ValueText is "InTransactionAsync");
        Assert.DoesNotContain("RepeatableRead", write.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void OutboundStatusChanges_UseTheJournalRetentionPolicyInTheSameStatement() {
        ExpressionSyntax[] writes = [.. ReadServices().SelectMany(root => root.DescendantNodes().OfType<ExpressionSyntax>())
            .Where(expression => expression is InterpolatedStringExpressionSyntax or LiteralExpressionSyntax)
            .Where(expression => expression.ToString().Contains("update mailrelay_outbound_emails", StringComparison.OrdinalIgnoreCase) &&
                expression.ToString().Contains("set status", StringComparison.OrdinalIgnoreCase))];
        Assert.NotEmpty(writes);
        Assert.All(writes, statement => {
            string[] retention = [.. statement.DescendantNodes().OfType<MemberAccessExpressionSyntax>()
                .Where(member => member.Expression is IdentifierNameSyntax { Identifier.ValueText: "MailRelayContentSql" })
                .Select(member => member.Name.Identifier.ValueText)];
            if (!retention.Contains("Retire", StringComparer.Ordinal)) {
                Assert.Contains("JournalSubject", retention, StringComparer.Ordinal);
                Assert.Contains("JournalText", retention, StringComparer.Ordinal);
                Assert.Contains("html_body =", statement.ToString(), StringComparison.OrdinalIgnoreCase);
            }
        });
    }

    [Fact]
    public void MessageDetails_LoadSuppressionStatusWithoutOpeningASecondConnection() {
        MethodDeclarationSyntax method = Assert.Single(ReadServices()
            .SelectMany(root => root.DescendantNodes().OfType<MethodDeclarationSyntax>()),
            candidate => candidate.Identifier.ValueText is "GetMessageDetailsAsync");
        Assert.Contains("mailrelay_suppressions", method.ToString(), StringComparison.OrdinalIgnoreCase);
        Assert.False(Calls(method, "GetSuppressedRecipientsAsync"));
    }

    private static bool Calls(SyntaxNode method, string name) =>
        method.DescendantNodes().OfType<InvocationExpressionSyntax>().Any(call =>
            (call.Expression is MemberAccessExpressionSyntax member && string.Equals(member.Name.Identifier.ValueText, name, StringComparison.Ordinal)) ||
            (call.Expression is SimpleNameSyntax local && string.Equals(local.Identifier.ValueText, name, StringComparison.Ordinal)));

    private static IEnumerable<SyntaxNode> ReadServices() {
        string services = ArchitectureTestPaths.FromRoot("Services", "MailRelay", "FoodDiary.MailRelay.Infrastructure", "Services");
        foreach (string file in Directory.EnumerateFiles(services, "*.cs", SearchOption.AllDirectories)) {
            yield return CSharpSyntaxTree.ParseText(File.ReadAllText(file)).GetRoot();
        }
    }
}
