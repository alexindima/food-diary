using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class AiTokenSumAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0028";
    private const string UsageType = "FoodDiary.Modules.Ai.Domain.Entities.AiUsage";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Accumulate AI usage in 64 bits",
        "Cast '{0}' to long inside the selector so the sum cannot overflow Int32",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterOperationAction(AnalyzeSum, OperationKind.Invocation);
    }

    private static void AnalyzeSum(OperationAnalysisContext context) {
        var sum = (IInvocationOperation)context.Operation;
        IMethodSymbol method = sum.TargetMethod;
        if (method.Name is not ("Sum" or "SumAsync")) {
            return;
        }

        ITypeSymbol accumulator = method.ReturnType;
        if (method.Name is "SumAsync") {
            if (method.ContainingType.ToDisplayString() is not "Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions" ||
                accumulator is not INamedTypeSymbol { TypeArguments.Length: 1 } task) {
                return;
            }
            accumulator = task.TypeArguments[0];
        } else if (!IsLinq(method)) {
            return;
        }

        if (accumulator is INamedTypeSymbol { OriginalDefinition.SpecialType: SpecialType.System_Nullable_T } nullable) {
            accumulator = nullable.TypeArguments[0];
        }
        if (accumulator.SpecialType != SpecialType.System_Int32) {
            return;
        }

        IOperation? selector = Argument(sum, "selector");
        if (selector is null && Argument(sum, "source") is IInvocationOperation { TargetMethod.Name: "Select" } select &&
            IsLinq(select.TargetMethod)) {
            selector = Argument(select, "selector");
        }
        if (selector is IDelegateCreationOperation creation) {
            selector = creation.Target;
        }
        if (selector is not IAnonymousFunctionOperation lambda) {
            return;
        }

        foreach (IReturnOperation statement in lambda.Body.Operations.OfType<IReturnOperation>()) {
            if (TokenField(statement.ReturnedValue) is { } token) {
                context.ReportDiagnostic(Diagnostic.Create(Rule, token.Syntax.GetLocation(), token.Property.Name));
                return;
            }
        }
    }

    private static bool IsLinq(IMethodSymbol method) =>
        method.ContainingType.ToDisplayString() is "System.Linq.Enumerable" or "System.Linq.Queryable";

    private static IOperation? Argument(IInvocationOperation call, string name) {
        IOperation? value = call.Arguments.FirstOrDefault(arg => string.Equals(arg.Parameter?.Name, name, StringComparison.Ordinal))?.Value;
        while (value is IConversionOperation conversion) {
            value = conversion.Operand;
        }
        return value;
    }

    private static IPropertyReferenceOperation? TokenField(IOperation? value) => value switch {
        IPropertyReferenceOperation property when property.Property.Name is "InputTokens" or "OutputTokens" or "TotalTokens"
            && property.Property.ContainingType.ToDisplayString() is UsageType => property,
        IConversionOperation cast => TokenField(cast.Operand),
        IBinaryOperation { OperatorKind: BinaryOperatorKind.Add or BinaryOperatorKind.Subtract } binary =>
            TokenField(binary.LeftOperand) ?? TokenField(binary.RightOperand),
        IConditionalOperation choice => TokenField(choice.WhenTrue) ?? TokenField(choice.WhenFalse),
        _ => null,
    };
}
