using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class RequiresTransactionAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0023";
    private const string Messaging = "FoodDiary.Application.Contracts.Common.Abstractions.Messaging.";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Protect immediate writes with an active transaction",
        "'{0}' requires an active transaction. Use IAtomicCommand for a retry-safe outer request or IRequiresTransaction for a caller-owned transaction.",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? attribute = start.Compilation.GetTypeByMetadataName(Messaging + "RequiresTransactionAttribute");
            INamedTypeSymbol? handler = start.Compilation.GetTypeByMetadataName("FoodDiary.Mediator.IRequestHandler`2");
            if (attribute is null || handler is null) {
                return;
            }

            INamedTypeSymbol? atomic = start.Compilation.GetTypeByMetadataName(Messaging + "IAtomicCommand");
            INamedTypeSymbol? callerOwned = start.Compilation.GetTypeByMetadataName(Messaging + "IRequiresTransaction");
            start.RegisterOperationBlockStartAction(block => {
                if (!IsUnprotectedHandler(block.OwningSymbol, handler, atomic, callerOwned)) {
                    return;
                }
                block.RegisterOperationAction(operation => AnalyzeMethod(operation, attribute),
                    OperationKind.Invocation, OperationKind.MethodReference);
            });
        });
    }

    private static bool IsUnprotectedHandler(ISymbol owner, INamedTypeSymbol handler, INamedTypeSymbol? atomic, INamedTypeSymbol? callerOwned) {
        if (owner.ContainingType is not { } type) {
            return false;
        }
        bool hasUnprotectedRequest = false;
        foreach (INamedTypeSymbol contract in type.AllInterfaces) {
            if (!SymbolEqualityComparer.Default.Equals(contract.OriginalDefinition, handler)) {
                continue;
            }
            bool protectedRequest = contract.TypeArguments[0].AllInterfaces.Any(marker =>
                SymbolEqualityComparer.Default.Equals(marker, atomic) || SymbolEqualityComparer.Default.Equals(marker, callerOwned));
            if (contract.GetMembers("Handle").Any(member =>
                SymbolEqualityComparer.Default.Equals(type.FindImplementationForInterfaceMember(member), owner))) {
                return !protectedRequest;
            }
            hasUnprotectedRequest |= !protectedRequest;
        }
        // Helpers on the handler may be shared by all its requests.
        return hasUnprotectedRequest;
    }

    private static void AnalyzeMethod(OperationAnalysisContext context, INamedTypeSymbol attribute) {
        IMethodSymbol method = context.Operation is IInvocationOperation invocation
            ? invocation.TargetMethod : ((IMethodReferenceOperation)context.Operation).Method;
        if (!HasAttribute(method, attribute) && !ImplementsMarkedPort(method, attribute)) {
            return;
        }

        SyntaxNode node = context.Operation.Syntax;
        if (node is InvocationExpressionSyntax call) {
            node = call.Expression;
        }
        Location location = node switch {
            MemberAccessExpressionSyntax access => access.Name.Identifier.GetLocation(),
            MemberBindingExpressionSyntax binding => binding.Name.Identifier.GetLocation(),
            SimpleNameSyntax name => name.Identifier.GetLocation(),
            _ => node.GetLocation(),
        };
        context.ReportDiagnostic(Diagnostic.Create(Rule, location, method.Name));
    }

    private static bool ImplementsMarkedPort(IMethodSymbol method, INamedTypeSymbol attribute) {
        if (method.IsStatic || method.ContainingType.TypeKind == TypeKind.Interface) {
            return false;
        }
        foreach (INamedTypeSymbol contract in method.ContainingType.AllInterfaces) {
            foreach (ISymbol member in contract.GetMembers(method.Name)) {
                if (member is IMethodSymbol && HasAttribute(member, attribute)
                    && SymbolEqualityComparer.Default.Equals(method.OriginalDefinition,
                        method.ContainingType.FindImplementationForInterfaceMember(member)?.OriginalDefinition)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static bool HasAttribute(ISymbol method, INamedTypeSymbol attribute) =>
        method.GetAttributes().Any(candidate => SymbolEqualityComparer.Default.Equals(candidate.AttributeClass, attribute));
}
