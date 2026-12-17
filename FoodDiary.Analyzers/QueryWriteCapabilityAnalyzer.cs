using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class QueryWriteCapabilityAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0031";
    private const string Contracts = "FoodDiary.Application.Contracts.Common.Abstractions.";
    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId, "Keep query dependencies read-only",
        "Replace '{0}' with a read-only contract because query handlers cannot acquire IWriteCapability",
        "Reliability", DiagnosticSeverity.Warning, isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterCompilationStartAction(start => {
            INamedTypeSymbol? marker = start.Compilation.GetTypeByMetadataName(Contracts + "Persistence.IWriteCapability");
            INamedTypeSymbol? query = start.Compilation.GetTypeByMetadataName(Contracts + "Messaging.IQueryHandler`2");
            if (marker is null || query is null) {
                return;
            }
            start.RegisterSymbolAction(action => {
                var type = (INamedTypeSymbol)action.Symbol;
                if (!type.AllInterfaces.Any(i => SymbolEqualityComparer.Default.Equals(i.OriginalDefinition, query))) {
                    return;
                }
                foreach (IParameterSymbol parameter in type.InstanceConstructors.SelectMany(ctor => ctor.Parameters)) {
                    if (HasWriteAccess(parameter.Type, marker)) {
                        action.ReportDiagnostic(Diagnostic.Create(Rule, parameter.Locations.FirstOrDefault(), parameter.Type.Name));
                    }
                }
            }, SymbolKind.NamedType);
        });
    }

    private static bool HasWriteAccess(ITypeSymbol type, INamedTypeSymbol marker) => type switch {
        IArrayTypeSymbol array => HasWriteAccess(array.ElementType, marker),
        INamedTypeSymbol named => SymbolEqualityComparer.Default.Equals(named, marker) ||
            named.AllInterfaces.Contains(marker, SymbolEqualityComparer.Default) ||
            named.TypeArguments.Any(argument => HasWriteAccess(argument, marker)),
        _ => false,
    };
}
