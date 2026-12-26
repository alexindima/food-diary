using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class AiPromptTemplatesOwnershipTests {
    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.JobManager/Program.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableHosts_RegisterThePromptModule(string host) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(host));
        Assert.Contains("AddAiPromptTemplatesModule()", source, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(typeof(IAiPromptProvider))]
    [InlineData(typeof(IAiPromptTemplateWriteRepository))]
    [InlineData(typeof(IAiPromptTemplateReadModelRepository))]
    public void ProviderAndRepositoryPorts_AreInternalToTheOwnerBoundary(Type port) {
        Assert.Equal("FoodDiary.Modules.AiPromptTemplates.Application.Abstractions", port.Assembly.GetName().Name);
    }

    [Fact]
    public void PromptCatalog_ExposesOnlyOneDefinitionForTemplatesAndAi() {
        Assert.Equal("FoodDiary.Modules.AiPromptTemplates.Contracts", typeof(AiPromptCatalog).Assembly.GetName().Name);
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("Modules/Ai/Application.Abstractions/Prompts/AiPromptCatalog.cs")));
    }

    [Theory]
    [InlineData("Domain/Entities/AiPromptTemplate.cs")]
    [InlineData("Domain/Entities/AiPromptRevision.cs")]
    [InlineData("Infrastructure/Persistence/AiPromptProvider.cs")]
    [InlineData("Infrastructure/Persistence/AiPromptTemplateRepository.cs")]
    [InlineData("PersistenceModel/Configurations/AiPromptTemplateConfiguration.cs")]
    public void PromptPersistence_HasOneOwner(string relativePath) {
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "Ai", relativePath)), relativePath);
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "AiPromptTemplates", relativePath)), relativePath);
    }

    [Fact]
    public void SharedModel_RegistersPromptMappingsWithoutTheRuntimeAdapter() {
        string[] references = ProjectReferenceReader.ReadProjectReferences("FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj");
        Assert.Contains("FoodDiary.Modules.AiPromptTemplates.PersistenceModel", references, StringComparer.Ordinal);
        Assert.DoesNotContain("FoodDiary.Modules.AiPromptTemplates.Infrastructure", references, StringComparer.Ordinal);
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure/Persistence/FoodDiaryDbContext.cs"));
        Assert.Contains("ApplyAiPromptTemplatesPersistenceModel()", source, StringComparison.Ordinal);
    }
}
