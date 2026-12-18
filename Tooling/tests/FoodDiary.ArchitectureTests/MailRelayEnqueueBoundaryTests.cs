using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class MailRelayEnqueueBoundaryTests {
    [Fact]
    public void QueueReplay_UsesSeparateStatementsInOneTransactionAndTheDomainKey() {
        string file = ArchitectureTestPaths.FromRoot("Services", "MailRelay", "FoodDiary.MailRelay.Infrastructure", "Services",
            "MailRelayQueueStore.Queue.cs");
        SyntaxNode root = CSharpSyntaxTree.ParseText(File.ReadAllText(file)).GetRoot();
        MethodDeclarationSyntax insert = Assert.Single(root.DescendantNodes().OfType<MethodDeclarationSyntax>(),
            method => method.Identifier.ValueText is "InsertQueuedEmailAsync");

        MemberAccessExpressionSyntax key = Assert.Single(insert.DescendantNodes().OfType<MemberAccessExpressionSyntax>(),
            access => access.Name.Identifier.ValueText is "DeduplicationKey");
        Assert.DoesNotContain(insert.DescendantNodes().OfType<MemberAccessExpressionSyntax>(),
            access => access.Name.Identifier.ValueText is "IdempotencyKey");

        InvocationExpressionSyntax[] statements = [.. insert.DescendantNodes().OfType<InvocationExpressionSyntax>()
            .Where(call => call.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "QueryInTransactionAsync" })];
        Assert.Equal(2, statements.Length);
        Assert.True(key.SpanStart < statements[0].SpanStart);
        Assert.True(statements[0].Span.End < statements[1].SpanStart);
        SeparatedSyntaxList<ArgumentSyntax> write = statements[0].ArgumentList.Arguments;
        SeparatedSyntaxList<ArgumentSyntax> read = statements[1].ArgumentList.Arguments;
        Assert.True(SyntaxFactory.AreEquivalent(write[0], read[0]), "Both statements must use the same connection.");
        Assert.True(SyntaxFactory.AreEquivalent(write[1], read[1]), "Both statements must use the same transaction.");
        Assert.False(SyntaxFactory.AreEquivalent(write[2], read[2]), "Read the conflicting key in a fresh SELECT.");
    }
}
