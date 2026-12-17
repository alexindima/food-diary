using System;
using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CollectionRevisionAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0032";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Protect editable child collections",
        "Carry the editor's original string ExpectedRevision on '{0}' and check it before replacing children",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterSymbolAction(AnalyzeCommand, SymbolKind.NamedType);
    }

    private static void AnalyzeCommand(SymbolAnalysisContext context) {
        var command = (INamedTypeSymbol)context.Symbol;
        if (command.IsAbstract || !command.Name.EndsWith("Command", StringComparison.Ordinal) ||
            !(command.Name.StartsWith("Update", StringComparison.Ordinal) || command.Name.StartsWith("Save", StringComparison.Ordinal) ||
              command.Name.StartsWith("Replace", StringComparison.Ordinal) || command.Name.StartsWith("Edit", StringComparison.Ordinal))) {
            return;
        }
        bool hasChildren = false;
        for (INamedTypeSymbol? type = command; type is not null; type = type.BaseType) {
            foreach (IPropertySymbol property in type.GetMembers().OfType<IPropertySymbol>()) {
                if (property.IsStatic || property.GetMethod?.DeclaredAccessibility != Accessibility.Public) {
                    continue;
                }
                if (property.Name is "ExpectedRevision" && property.Type.SpecialType == SpecialType.System_String) {
                    return;
                }
                hasChildren |= property.Type is IArrayTypeSymbol array
                    ? IsChild(array.ElementType)
                    : property.Type is INamedTypeSymbol named && (IsSequence(named) || named.AllInterfaces.Any(IsSequence));
            }
        }
        if (hasChildren) {
            context.ReportDiagnostic(Diagnostic.Create(Rule, command.Locations.FirstOrDefault(), command.Name));
        }
    }

    private static bool IsSequence(INamedTypeSymbol type) =>
        type.OriginalDefinition.SpecialType == SpecialType.System_Collections_Generic_IEnumerable_T && IsChild(type.TypeArguments[0]);

    private static bool IsChild(ITypeSymbol element) =>
        element.SpecialType is not (SpecialType.System_String or SpecialType.System_Char or SpecialType.System_Byte);
}
