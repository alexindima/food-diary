using System.Collections.Immutable;
using System.Linq;
using System.Threading;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class StablePagingAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0030";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Order SQL pages deterministically",
        "Order by row identity before Skip, for example ThenBy(row => row.Id)",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterOperationAction(AnalyzeSkip, OperationKind.Invocation);
    }

    private static void AnalyzeSkip(OperationAnalysisContext context) {
        var call = (IInvocationOperation)context.Operation;
        if (call.TargetMethod.Name is not "Skip" || call.TargetMethod.ContainingType.ToDisplayString() is not "System.Linq.Queryable" ||
            call.SemanticModel is not { } model || IsStable(Argument(call, 0), model, context.CancellationToken, 0)) {
            return;
        }
        Location location = call.Syntax is InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax access }
            ? access.Name.GetLocation() : call.Syntax.GetLocation();
        context.ReportDiagnostic(Diagnostic.Create(Rule, location));
    }

    // Follow the source only. A nested OrderBy inside a predicate cannot order the page.
    private static bool IsStable(IOperation? source, SemanticModel model, CancellationToken token, int depth) {
        if (depth > 16) {
            return false;
        }
        token.ThrowIfCancellationRequested();
        bool Check(IOperation? value) => IsStable(value, model, token, depth + 1);
        bool CheckExpression(ExpressionSyntax expression) => Check(model.GetOperation(expression, token));
        switch (Unwrap(source)) {
            case ILocalReferenceOperation local when Declaration(local.Local, model, token) is VariableDeclaratorSyntax { Initializer: { } initializer }:
                // The initializer proves nothing after a conditional reassignment.
                // Require the final key at the call site in that case.
                BlockSyntax? block = initializer.FirstAncestorOrSelf<BlockSyntax>();
                return block?.DescendantNodes().OfType<AssignmentExpressionSyntax>()
                    .Any(assignment => assignment.SpanStart < local.Syntax.SpanStart &&
                        SymbolEqualityComparer.Default.Equals(model.GetSymbolInfo(assignment.Left, token).Symbol, local.Local)) == false
                    && CheckExpression(initializer.Value);
            case IConditionalOperation choice:
                return Check(choice.WhenTrue) && Check(choice.WhenFalse);
            case ISwitchExpressionOperation selection:
                return selection.Arms.All(arm => Check(arm.Value));
            case IInvocationOperation call:
                string owner = call.TargetMethod.ContainingType.ToDisplayString();
                if (owner is "System.Linq.Queryable") {
                    return call.TargetMethod.Name switch {
                        "OrderBy" or "OrderByDescending" or "ThenBy" or "ThenByDescending" => OrdersByIdentity(call),
                        "Where" or "Select" or "Take" or "AsQueryable" => Check(Argument(call, 0)),
                        _ => false,
                    };
                }
                if (owner is "Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions" &&
                    call.TargetMethod.Name is "AsNoTracking" or "AsSplitQuery" or "AsSingleQuery") {
                    return Check(Argument(call, 0));
                }
                // Keep ordering helpers local so every returned branch is checkable.
                if (Declaration(call.TargetMethod, model, token) is MethodDeclarationSyntax method) {
                    if (method.ExpressionBody is { } expressionBody) {
                        return CheckExpression(expressionBody.Expression);
                    }
                    ExpressionSyntax[] returns = [.. method.DescendantNodes(node => node is not AnonymousFunctionExpressionSyntax
                        and not LocalFunctionStatementSyntax).OfType<ReturnStatementSyntax>().Select(r => r.Expression).OfType<ExpressionSyntax>()];
                    return returns.Length > 0 && returns.All(CheckExpression);
                }
                return false;
            default:
                return false;
        }
    }

    private static bool OrdersByIdentity(IInvocationOperation call) {
        if (Argument(call, 1) is not IAnonymousFunctionOperation lambda ||
            lambda.Body.Operations.OfType<IReturnOperation>().FirstOrDefault()?.ReturnedValue is not { } value) {
            return false;
        }
        IOperation? key = Unwrap(value);
        if (key is IParameterReferenceOperation && Argument(call, 0) is IInvocationOperation { TargetMethod.Name: "Distinct" }) {
            return true;
        }
        if (key is not IPropertyReferenceOperation { Property.Name: "Id" } identity) {
            return false;
        }
        if (identity.Property.ContainingType.IsAnonymousType && !IsForwardedIdentity(identity.Property)) {
            return false;
        }
        IOperation? root = identity.Instance;
        while (root is IPropertyReferenceOperation member) {
            root = member.Instance;
        }
        return root is IParameterReferenceOperation parameter &&
            SymbolEqualityComparer.Default.Equals(parameter.Parameter, lambda.Symbol.Parameters[0]);
    }

    // An anonymous property called Id may just be a renamed date or sort value.
    private static bool IsForwardedIdentity(IPropertySymbol property) =>
        property.DeclaringSyntaxReferences.Length > 0 && property.DeclaringSyntaxReferences.All(reference =>
            reference.GetSyntax().FirstAncestorOrSelf<AnonymousObjectMemberDeclaratorSyntax>()?.Expression
                is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Id" });

    private static SyntaxNode? Declaration(ISymbol symbol, SemanticModel model, CancellationToken token) =>
        symbol.DeclaringSyntaxReferences.FirstOrDefault(reference => reference.SyntaxTree == model.SyntaxTree)?.GetSyntax(token);

    private static IOperation? Argument(IInvocationOperation call, int ordinal) =>
        Unwrap(call.Arguments.FirstOrDefault(arg => arg.Parameter?.Ordinal == ordinal)?.Value);

    private static IOperation? Unwrap(IOperation? value) {
        while (value is IConversionOperation conversion) {
            value = conversion.Operand;
        }
        return value;
    }
}
