using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Operations;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class WritePreconditionAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0027";
    private const string Mvc = "Microsoft.AspNetCore.Mvc.";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Require and forward write preconditions",
        "Declare '{0}' as a non-nullable [FromQuery, BindRequired] parameter without a default and pass it to the write command",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterOperationBlockAction(AnalyzeAction);
    }

    private static void AnalyzeAction(OperationBlockAnalysisContext context) {
        if (context.OwningSymbol is not IMethodSymbol {
                MethodKind: MethodKind.Ordinary, DeclaredAccessibility: Accessibility.Public, IsStatic: false,
            } method || !method.GetAttributes().Any(a =>
                a.AttributeClass?.ToDisplayString() is Mvc + "HttpPutAttribute" or Mvc + "HttpPatchAttribute" or Mvc + "HttpPostAttribute") ||
            method.GetAttributes().Any(a => a.AttributeClass?.ToDisplayString() is Mvc + "NonActionAttribute")) {
            return;
        }

        foreach (IParameterSymbol parameter in method.Parameters) {
            AttributeData? query = parameter.GetAttributes().FirstOrDefault(a =>
                a.AttributeClass?.ToDisplayString() is Mvc + "FromQueryAttribute");
            if (query is null || (!IsPrecondition(parameter.Name) && !query.NamedArguments.Any(pair =>
                    pair.Key is "Name" && pair.Value.Value is string name && IsPrecondition(name)))) {
                continue;
            }

            if (parameter.IsOptional || parameter.HasExplicitDefaultValue ||
                parameter.NullableAnnotation == NullableAnnotation.Annotated ||
                parameter.Type.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T ||
                !parameter.GetAttributes().Any(a => a.AttributeClass?.ToDisplayString() is Mvc + "ModelBinding.BindRequiredAttribute") ||
                !ForwardsToWrite(context.OperationBlocks, parameter)) {
                context.ReportDiagnostic(Diagnostic.Create(Rule, parameter.Locations[0], parameter.Name));
            }
        }
    }

    private static bool IsPrecondition(string name) {
        const string prefix = "expected";
        return name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) &&
            (name.Length == prefix.Length || char.IsUpper(name[prefix.Length]));
    }

    private static bool ForwardsToWrite(ImmutableArray<IOperation> blocks, IParameterSymbol parameter) {
        IOperation[] operations = [.. blocks.SelectMany(block => block.DescendantsAndSelf())];
        IOperation[] writes = [.. operations
            .Where(op => op is IVariableDeclaratorOperation or ISimpleAssignmentOperation)
            .OrderByDescending(op => op.Syntax.Span.End)];

        // The response mapper, validation and logging are not inputs to the write. Follow
        // the request argument by ordinal, including named arguments and staged mappings.
        bool dispatched = false;
        foreach (IInvocationOperation call in operations.OfType<IInvocationOperation>()) {
            if (call.TargetMethod.Name is not ("HandleOk" or "HandleNoContent" or "HandleCreated" or
                "HandleAccepted" or "HandleOptional" or "HandleFile" or "Send") ||
                call.Arguments.FirstOrDefault(a => a.Parameter?.Ordinal == 0) is not { } request) {
                continue;
            }
            if (!CarriesParameter(request.Value)) {
                return false;
            }
            dispatched = true;
        }

        // Direct action returns can also construct a command or invoke another dispatcher.
        return dispatched || operations.OfType<IReturnOperation>().Any(result =>
            CarriesParameter(result.ReturnedValue, isArgument: false));

        // Trace each reference at its use site. A later reassignment cannot invalidate
        // an earlier copy, and a discarded initializer cannot stand in for a later value.
        bool ReferenceCarriesParameter(ISymbol symbol, int position, bool isArgument) {
            foreach (IOperation write in writes) {
                if (write.Syntax.Span.End > position) {
                    continue;
                }

                ISymbol? target = write switch {
                    IVariableDeclaratorOperation declaration => declaration.Symbol,
                    ISimpleAssignmentOperation { Target: ILocalReferenceOperation local } => local.Local,
                    ISimpleAssignmentOperation { Target: IParameterReferenceOperation input } => input.Parameter,
                    _ => null,
                };
                if (SymbolEqualityComparer.Default.Equals(target, symbol)) {
                    return CarriesParameter(write is ISimpleAssignmentOperation assignment
                        ? assignment.Value : ((IVariableDeclaratorOperation)write).Initializer?.Value, isArgument);
                }
            }
            return isArgument && SymbolEqualityComparer.Default.Equals(symbol, parameter);
        }

        bool CarriesParameter(IOperation? value, bool isArgument = true) => value switch {
            IParameterReferenceOperation reference => ReferenceCarriesParameter(reference.Parameter, reference.Syntax.SpanStart, isArgument),
            ILocalReferenceOperation local => ReferenceCarriesParameter(local.Local, local.Syntax.SpanStart, isArgument),
            IConversionOperation conversion => CarriesParameter(conversion.Operand, isArgument),
            IParenthesizedOperation group => CarriesParameter(group.Operand, isArgument),
            IAwaitOperation awaited => CarriesParameter(awaited.Operation, isArgument),
            IConditionalOperation choice => CarriesParameter(choice.WhenTrue, isArgument) && CarriesParameter(choice.WhenFalse, isArgument),
            IObjectCreationOperation creation => creation.Arguments.Any(arg => CarriesParameter(arg.Value)) ||
                creation.Initializer?.Initializers.OfType<ISimpleAssignmentOperation>().Any(a => CarriesParameter(a.Value)) == true,
            IInvocationOperation invocation => invocation.Arguments.Any(arg => CarriesParameter(arg.Value)),
            _ => false,
        };
    }
}
