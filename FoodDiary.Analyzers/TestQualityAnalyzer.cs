using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class TestQualityAnalyzer : DiagnosticAnalyzer {
    public const string DuplicateId = "FD0024";
    public const string EmptyId = "FD0025";
    public const string AssertionId = "FD0026";

    private static readonly DiagnosticDescriptor Duplicate = new(
        DuplicateId, "Duplicate xUnit test",
        "This test repeats '{0}' with identical inputs and checks. Keep one test or use distinct scenarios.",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    private static readonly DiagnosticDescriptor Empty = new(
        EmptyId, "Empty xUnit test",
        "Exercise the behavior under test or remove this empty placeholder",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    private static readonly DiagnosticDescriptor Assertion = new(
        AssertionId, "Trivial xUnit assertion",
        "Assert.{0} cannot detect a change here. Compare an observed result with an independent expectation.",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Duplicate, Empty, Assertion];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? fact = start.Compilation.GetTypeByMetadataName("Xunit.FactAttribute");
            if (fact is null) {
                return;
            }

            INamedTypeSymbol? task = start.Compilation.GetTypeByMetadataName("System.Threading.Tasks.Task");
            start.RegisterSyntaxNodeAction(ctx => AnalyzeTests(ctx, fact, task),
                SyntaxKind.ClassDeclaration, SyntaxKind.RecordDeclaration, SyntaxKind.StructDeclaration, SyntaxKind.RecordStructDeclaration);

            if (start.Compilation.GetTypeByMetadataName("Xunit.Assert") is { } assert) {
                start.RegisterOperationAction(ctx => AnalyzeAssertion(ctx, assert), OperationKind.Invocation);
            }
        });
    }

    private static void AnalyzeTests(SyntaxNodeAnalysisContext context, INamedTypeSymbol fact, INamedTypeSymbol? task) {
        // Keep the same binding context. Partial declarations can import different aliases or static helpers.
        var tests = new Dictionary<string, MethodDeclarationSyntax>(StringComparer.Ordinal);
        foreach (MethodDeclarationSyntax method in ((TypeDeclarationSyntax)context.Node).Members.OfType<MethodDeclarationSyntax>()) {
            if (method.AttributeLists.Count == 0 || (method.Body is null && method.ExpressionBody is null) ||
                context.SemanticModel.GetDeclaredSymbol(method, context.CancellationToken) is not { } symbol ||
                !symbol.GetAttributes().Any(attribute => IsFact(attribute.AttributeClass, fact))) {
                continue;
            }

            if (IsEmpty(method, task, context)) {
                context.ReportDiagnostic(Diagnostic.Create(Empty, method.Identifier.GetLocation()));
                continue;
            }

            // Preserve all data rows, traits, skip conditions and literal values. Only ignore trivia and the test name.
            string key = string.Join("\u001f", method.DescendantTokens().Where(t => t != method.Identifier).Select(t => t.Text));
            if (!tests.TryGetValue(key, out MethodDeclarationSyntax? first)) {
                tests.Add(key, method);
            } else if (SyntaxFactory.AreEquivalent(first, method.WithIdentifier(first.Identifier)) &&
                !UsesCallerIdentity(method, context)) {
                context.ReportDiagnostic(Diagnostic.Create(Duplicate, method.Identifier.GetLocation(),
                    additionalLocations: [first.Identifier.GetLocation()], properties: null, first.Identifier.ValueText));
            }
        }
    }

    private static bool IsFact(INamedTypeSymbol? type, INamedTypeSymbol fact) {
        for (; type is not null; type = type.BaseType) {
            if (SymbolEqualityComparer.Default.Equals(type, fact)) {
                return true;
            }
        }

        return false;
    }

    private static bool UsesCallerIdentity(MethodDeclarationSyntax method, SyntaxNodeAnalysisContext context) =>
        context.SemanticModel.GetOperation(method, context.CancellationToken)?.Descendants()
            .OfType<IArgumentOperation>().Any(argument => argument.IsImplicit &&
                argument.Parameter?.GetAttributes().Any(attribute =>
                    attribute.AttributeClass?.Name is "CallerMemberNameAttribute" or "CallerLineNumberAttribute" or
                        "CallerArgumentExpressionAttribute") == true) == true;

    private static bool IsEmpty(MethodDeclarationSyntax method, INamedTypeSymbol? task, SyntaxNodeAnalysisContext context) {
        if (method.Body is { Statements.Count: 0 }) {
            return true;
        }

        ExpressionSyntax? result = method.ExpressionBody?.Expression;
        if (method.Body is { Statements.Count: 1 } body && body.Statements[0] is ReturnStatementSyntax statement) {
            if (statement.Expression is null) {
                return true;
            }

            result = statement.Expression;
        } else if (method.Body is { Statements.Count: 1 } single && single.Statements[0] is ExpressionStatementSyntax expression) {
            result = expression.Expression;
        }

        if (result is AwaitExpressionSyntax awaited) {
            result = awaited.Expression;
        }

        return result is not null &&
            context.SemanticModel.GetSymbolInfo(result, context.CancellationToken).Symbol is IPropertySymbol { Name: "CompletedTask" } property &&
            SymbolEqualityComparer.Default.Equals(property.ContainingType, task);
    }

    private static void AnalyzeAssertion(OperationAnalysisContext context, INamedTypeSymbol assert) {
        var call = (IInvocationOperation)context.Operation;
        if (!SymbolEqualityComparer.Default.Equals(call.TargetMethod.ContainingType, assert)) {
            return;
        }

        bool trivial = call.TargetMethod.Name switch {
            "True" or "False" when call.Arguments.FirstOrDefault(a => a.Parameter?.Ordinal == 0) is { } condition =>
                Operand(condition) is ILiteralOperation { ConstantValue: { HasValue: true, Value: bool value } } &&
                value == string.Equals(call.TargetMethod.Name, "True", StringComparison.Ordinal),
            "Same" when call.Arguments.Length == 2 && Operand(call.Arguments[0]).Type?.IsReferenceType == true =>
                IsSameValue(Operand(call.Arguments[0]), Operand(call.Arguments[1])),
            // Custom equality and sequence enumeration may themselves be the behavior under test.
            "Equal" when call.Arguments.Length == 2 && IsScalar(Operand(call.Arguments[0])) =>
                IsSameValue(Operand(call.Arguments[0]), Operand(call.Arguments[1])),
            _ => false,
        };
        if (trivial) {
            context.ReportDiagnostic(Diagnostic.Create(Assertion, call.Syntax.GetLocation(), call.TargetMethod.Name));
        }
    }

    private static bool IsScalar(IOperation value) =>
        value.Type?.TypeKind == TypeKind.Enum ||
        value.Type?.SpecialType is >= SpecialType.System_Boolean and <= SpecialType.System_String;

    private static IOperation Operand(IArgumentOperation argument) {
        IOperation value = argument.Value;
        while (value is IConversionOperation { IsImplicit: true, OperatorMethod: null } conversion) {
            value = conversion.Operand;
        }

        return value;
    }

    private static bool IsSameValue(IOperation left, IOperation right) => (left, right) switch {
        (ILiteralOperation a, ILiteralOperation b) => SyntaxFactory.AreEquivalent(a.Syntax, b.Syntax),
        (ILocalReferenceOperation a, ILocalReferenceOperation b) => SymbolEqualityComparer.Default.Equals(a.Local, b.Local),
        (IParameterReferenceOperation a, IParameterReferenceOperation b) => SymbolEqualityComparer.Default.Equals(a.Parameter, b.Parameter),
        _ => false,
    };
}
