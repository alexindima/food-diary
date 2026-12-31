using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class DietologistModuleBoundaryTests {
    [Fact]
    public void DietologistApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Dietologist");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Dietologist", "Application");

        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
        Assert.True(File.Exists(Path.Combine(extractedRoot, "FoodDiary.Modules.Dietologist.Application.csproj")));
    }

    [Fact]
    public void CoreApplication_DoesNotReferenceExtractedDietologistAssembly() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Shared/FoodDiary.Application.Runtime/FoodDiary.Application.Runtime.csproj");

        Assert.DoesNotContain("FoodDiary.Modules.Dietologist.Application", references, StringComparer.Ordinal);
    }

    [Fact]
    public void ExtractedDietologistAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Dietologist/Application/FoodDiary.Modules.Dietologist.Application.csproj");
        string[] expectedReferences = ["FoodDiary.Application.Contracts", "FoodDiary.Audit.Contracts", "FoodDiary.Authentication.Contracts", "FoodDiary.Email.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.Dietologist.Application.Abstractions", "FoodDiary.Modules.Dietologist.Contracts", "FoodDiary.Modules.Dietologist.Domain", "FoodDiary.Modules.EmailTemplates.Contracts", "FoodDiary.Modules.Meals.Domain.Contracts", "FoodDiary.Modules.Notifications.Contracts", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"];

        Assert.Equal(expectedReferences, references);
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.JobManager/Program.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterDietologistModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));

        Assert.Contains("AddDietologistModule()", source, StringComparison.Ordinal);
    }

    [Fact]
    public void Dietologist_DoesNotDependOnAuthenticationOrNotificationImplementationNamespaces() {
        string root = ArchitectureTestPaths.FromRoot("Modules", "Dietologist", "Application");
        string[] forbiddenPrefixes = [
            "FoodDiary.Application.Authentication",
            "FoodDiary.Modules.Notifications.Application",
        ];

        string[] violations = [.. SourceScanner.SourceFiles(root)
            .SelectMany(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetRoot()
                .DescendantNodes()
                .OfType<UsingDirectiveSyntax>()
                .Select(usingDirective => new {
                    Path = Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path),
                    Namespace = usingDirective.Name?.ToString() ?? string.Empty,
                }))
            .Where(item => forbiddenPrefixes.Any(prefix => item.Namespace.StartsWith(prefix, StringComparison.Ordinal)))
            .Select(item => $"{item.Path}: {item.Namespace}")];

        Assert.Empty(violations);
    }

    [Fact]
    public void Dietologist_DoesNotDependOnOtherApplicationFeatures() {
        string root = ArchitectureTestPaths.FromRoot("Modules", "Dietologist", "Application");
        string[] allowedPrefixes = [
            "FoodDiary.Application.Contracts.",
            "FoodDiary.Modules.Dietologist.Application",
        ];

        string[] violations = [.. SourceScanner.SourceFiles(root)
            .SelectMany(path => CSharpSyntaxTree.ParseText(File.ReadAllText(path)).GetRoot()
                .DescendantNodes()
                .OfType<UsingDirectiveSyntax>()
                .Select(usingDirective => new {
                    Path = Path.GetRelativePath(ArchitectureTestPaths.RepositoryRoot, path),
                    Namespace = usingDirective.Name?.ToString() ?? string.Empty,
                }))
            .Where(item => item.Namespace.StartsWith("FoodDiary.Application.", StringComparison.Ordinal))
            .Where(item => !allowedPrefixes.Any(prefix => item.Namespace.StartsWith(prefix, StringComparison.Ordinal)))
            .Select(item => $"{item.Path}: {item.Namespace}")];

        Assert.Empty(violations);
    }
}
