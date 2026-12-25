using System.Collections.Immutable;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;

namespace FoodDiary.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class CapitalizationAfterDigitAnalyzer : DiagnosticAnalyzer {
    public const string DiagnosticId = "FD0044";

    private static readonly DiagnosticDescriptor Rule = new(
        DiagnosticId,
        "Capitalize letters after digits in property and local variable names",
        "Capitalize letters immediately after digits in '{0}'{1}",
        "Style",
        DiagnosticSeverity.Warning,
        isEnabledByDefault: false);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics => [Rule];

    public override void Initialize(AnalysisContext context) {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterSymbolAction(AnalyzeProperty, SymbolKind.Property);
        context.RegisterSyntaxNodeAction(AnalyzeLocal, SyntaxKind.VariableDeclarator, SyntaxKind.SingleVariableDesignation,
            SyntaxKind.ForEachStatement, SyntaxKind.CatchDeclaration);
    }

    private static void AnalyzeProperty(SymbolAnalysisContext context) {
        var property = (IPropertySymbol)context.Symbol;
        if (property.IsOverride || GetSuggestion(property.Name) is not { } suggestion || ImplementsInterfaceProperty(property)) {
            return;
        }

        context.ReportDiagnostic(Diagnostic.Create(Rule, property.Locations[0], property.Name, suggestion));
    }

    private static bool ImplementsInterfaceProperty(IPropertySymbol property) {
        INamedTypeSymbol type = property.ContainingType;
        return !property.ExplicitInterfaceImplementations.IsEmpty || type.AllInterfaces.Any(contract =>
            contract.GetMembers(property.Name).Any(member =>
                SymbolEqualityComparer.Default.Equals(type.FindImplementationForInterfaceMember(member), property)));
    }

    private static void AnalyzeLocal(SyntaxNodeAnalysisContext context) {
        SyntaxToken identifier = context.Node switch {
            VariableDeclaratorSyntax variable when variable.Parent?.Parent is not BaseFieldDeclarationSyntax => variable.Identifier,
            SingleVariableDesignationSyntax designation => designation.Identifier,
            ForEachStatementSyntax loop => loop.Identifier,
            CatchDeclarationSyntax declaration => declaration.Identifier,
            _ => default,
        };

        if (GetSuggestion(identifier.ValueText) is { } suggestion) {
            context.ReportDiagnostic(Diagnostic.Create(Rule, identifier.GetLocation(), identifier.ValueText, suggestion));
        }
    }

    // Null means the name is valid. An empty suffix reports the violation without an unusable rename.
    private static string? GetSuggestion(string name) {
        char[]? corrected = null;
        for (int i = 1; i < name.Length; i++) {
            if (char.IsDigit(name[i - 1]) && char.IsLower(name[i])) {
                char upper = char.ToUpperInvariant(name[i]);
                if (upper == name[i]) {
                    return string.Empty;
                }
                corrected ??= name.ToCharArray();
                corrected[i] = upper;
            }
        }
        return corrected is null ? null : $", for example '{new string(corrected)}'";
    }
}
