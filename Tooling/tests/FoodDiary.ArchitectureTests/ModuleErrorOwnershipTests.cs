using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class ModuleErrorOwnershipTests {
    [Theory]
    [InlineData("DailyAdvices", "Common", "DailyAdviceErrors")]
    [InlineData("Dietologist", "Common", "DietologistErrors")]
    [InlineData("Fasting", "Common", "FastingErrors")]
    [InlineData("Hydration", "Common", "HydrationEntryErrors")]
    [InlineData("Meals", "Common", "MealErrors")]
    public void ErrorFactory_IsModuleOwnedWithoutCentralDependency(string module, string relativeFolder, string type) {
        const string abstractions = "Application.Abstractions";
        string source = ArchitectureTestPaths.FromRoot($"Modules/{module}/{abstractions}/{relativeFolder}/{type}.cs");
        Assert.True(File.Exists(source), $"Missing owned factory: {source}");
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot($"FoodDiary.Application.Abstractions/{module}/Common/{type}.cs")));
        string project = $"Modules/{module}/{abstractions}/FoodDiary.Modules.{module}.Application.Abstractions.csproj";
        string[] references = ProjectReferenceReader.ReadProjectReferences(project);
        Assert.Contains("FoodDiary.Results", references, StringComparer.Ordinal);
        // Only transport-neutral metadata and the local day range may cross this boundary.
        string[] expectedImports = module switch {
            "Dietologist" => [
                "FoodDiary.Application.Contracts.Common.Abstractions.Messaging.RequiresTransactionAttribute",
                "FoodDiary.Application.Contracts.Common.Abstractions.Persistence.IWriteCapability",
            ],
            "Meals" => [
                "FoodDiary.Application.Contracts.Common.Abstractions.Persistence.IWriteCapability",
                "FoodDiary.Application.Contracts.Common.Validation.LocalDayIntervals",
            ],
            "Hydration" => ["FoodDiary.Application.Contracts.Common.Validation.LocalDayIntervals"],
            _ => [],
        };
        Assert.Equal(expectedImports.Length > 0, references.Contains("FoodDiary.Application.Contracts", StringComparer.Ordinal));
        if (expectedImports.Length > 0) {
            AssertSharedImports(Assembly.Load($"FoodDiary.Modules.{module}.{abstractions}"), expectedImports);
        }
        string[] centralReferences = ProjectReferenceReader.ReadProjectReferences("Shared/FoodDiary.Application.Contracts/FoodDiary.Application.Contracts.csproj");
        Assert.DoesNotContain($"FoodDiary.Modules.{module}.Application.Abstractions", centralReferences, StringComparer.Ordinal);
    }

    private static void AssertSharedImports(Assembly assembly, string[] expected) {
        using FileStream file = File.OpenRead(assembly.Location);
        using var image = new PEReader(file);
        MetadataReader metadata = image.GetMetadataReader();
        IEnumerable<string> imports = metadata.TypeReferences.Select(handle => metadata.GetTypeReference(handle))
            .Where(type => type.ResolutionScope.Kind == HandleKind.AssemblyReference
                && metadata.GetString(metadata.GetAssemblyReference((AssemblyReferenceHandle)type.ResolutionScope).Name)
                    .Equals("FoodDiary.Application.Contracts", StringComparison.Ordinal))
            .Select(type => $"{metadata.GetString(type.Namespace)}.{metadata.GetString(type.Name)}");
        Assert.Equal(expected, imports.Order(StringComparer.Ordinal), StringComparer.Ordinal);
    }
}
