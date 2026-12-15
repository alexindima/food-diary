using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class RecordedDateContractTests {
    [Theory]
    [InlineData("BodyMetrics")]
    [InlineData("Exercises")]
    [InlineData("Hydration")]
    [InlineData("Meals")]
    public void RequiredDiaryDates_RejectMissingAndSentinelValues(string module) {
        string root = ArchitectureTestPaths.FromRoot("Modules", module, "Presentation");
        TypeDeclarationSyntax[] requests = [.. SourceScanner.SourceFiles(root)
            .SelectMany(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetRoot()
                .DescendantNodes().OfType<TypeDeclarationSyntax>())
            .Where(type => type.Identifier.ValueText.EndsWith("HttpRequest", StringComparison.Ordinal))];
        Assert.NotEmpty(requests);
        var inspected = new List<string>();
        var violations = new List<string>();
        foreach (TypeDeclarationSyntax request in requests) {
            if (request.ParameterList is { } parameters) {
                foreach (ParameterSyntax parameter in parameters.Parameters.Where(item => IsDate(item.Type))) {
                    Check(parameter.Identifier.ValueText, parameter.AttributeLists, positional: true);
                }
            }
            foreach (PropertyDeclarationSyntax property in request.Members.OfType<PropertyDeclarationSyntax>().Where(item => IsDate(item.Type))) {
                Check(property.Identifier.ValueText, property.AttributeLists, positional: false);
            }

            void Check(string member, SyntaxList<AttributeListSyntax> attributes, bool positional) {
                string name = $"{request.Identifier.ValueText}.{member}";
                inspected.Add(name);
                if (!attributes.Any(list => (!positional || string.Equals(list.Target?.Identifier.ValueText, "property", StringComparison.Ordinal)) && Has(list, "JsonRequired"))) {
                    violations.Add($"{name}: missing JsonRequired on the JSON property");
                }
                if (!attributes.Any(list => (!positional || list.Target?.Identifier.ValueText is null or "param") && Has(list, "RecordedDate"))) {
                    violations.Add($"{name}: missing RecordedDate on the MVC binding target");
                }
            }
        }
        Assert.NotEmpty(inspected);
        Assert.Empty(violations);
    }

    private static bool IsDate(TypeSyntax? type) => type?.ToString() is "DateTime" or "System.DateTime" or "global::System.DateTime";

    private static bool Has(AttributeListSyntax list, string name) =>
        list.Attributes.Any(item => string.Equals(item.Name.GetLastToken().ValueText, name, StringComparison.Ordinal)
            || string.Equals(item.Name.GetLastToken().ValueText, name + "Attribute", StringComparison.Ordinal));
}
