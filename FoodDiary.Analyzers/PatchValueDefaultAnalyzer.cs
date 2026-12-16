using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class PatchValueDefaultAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0029";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Distinguish omission from a PATCH default",
        "Make '{0}' nullable, require it with JsonRequired, or track its presence with a JSON-ignored '{0}Specified' boolean",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterSymbolAction(AnalyzeAction, SymbolKind.Method);
    }

    private static void AnalyzeAction(SymbolAnalysisContext context) {
        if (context.Symbol is not IMethodSymbol {
                MethodKind: MethodKind.Ordinary, DeclaredAccessibility: Accessibility.Public, IsStatic: false,
            } method || !HasAttribute(method, "Microsoft.AspNetCore.Mvc.HttpPatchAttribute") ||
            HasAttribute(method, "Microsoft.AspNetCore.Mvc.NonActionAttribute")) {
            return;
        }

        foreach (IParameterSymbol body in method.Parameters) {
            if (body.Type is not INamedTypeSymbol { IsRecord: true } request ||
                !HasAttribute(body, "Microsoft.AspNetCore.Mvc.FromBodyAttribute")) {
                continue;
            }

            foreach (IParameterSymbol field in request.InstanceConstructors.SelectMany(ctor => ctor.Parameters)) {
                if (!field.HasExplicitDefaultValue || !field.Type.IsValueType ||
                    field.Type.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T ||
                    request.GetMembers(field.Name).OfType<IPropertySymbol>().FirstOrDefault() is not { } property ||
                    property.IsRequired || HasAttribute(property, "System.Text.Json.Serialization.JsonRequiredAttribute") ||
                    HasAttribute(property, "System.Text.Json.Serialization.JsonIgnoreAttribute")) {
                    continue;
                }

                bool tracked = request.GetMembers(field.Name + "Specified").OfType<IPropertySymbol>().Any(marker =>
                    !marker.IsStatic && marker.Type.SpecialType == SpecialType.System_Boolean &&
                    HasAttribute(marker, "System.Text.Json.Serialization.JsonIgnoreAttribute"));
                if (!tracked) {
                    context.ReportDiagnostic(Diagnostic.Create(Rule, body.Locations[0], field.Name));
                }
            }
        }
    }

    private static bool HasAttribute(ISymbol symbol, string name) =>
        symbol.GetAttributes().Any(attribute => string.Equals(attribute.AttributeClass?.ToDisplayString(), name, StringComparison.Ordinal));
}
