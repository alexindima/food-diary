namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class EmailTemplatesOwnershipTests {
    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.JobManager/Program.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableHosts_RegisterTheTemplateModule(string host) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(host));
        Assert.Contains("AddEmailTemplatesModule()", source, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("FoodDiary.Infrastructure/Persistence/Email/EmailTemplateProvider.cs", "Infrastructure/Persistence/EmailTemplateProvider.cs")]
    [InlineData("Modules/Identity/Infrastructure/Persistence/Email/EmailTemplateProvider.cs", "Infrastructure/Persistence/EmailTemplateProvider.cs")]
    [InlineData("Modules/Identity/Infrastructure/Persistence/Admin/EmailTemplateRepository.cs", "Infrastructure/Persistence/EmailTemplateRepository.cs")]
    [InlineData("Modules/Identity/Contracts/Authentication/Common/IEmailTemplateProvider.cs", "Application.Abstractions/Common/IEmailTemplateProvider.cs")]
    [InlineData("Modules/Identity/PersistenceModel/Configurations/Email/EmailTemplateConfiguration.cs", "PersistenceModel/Configurations/EmailTemplateConfiguration.cs")]
    [InlineData("Platform/tests/FoodDiary.Infrastructure.Tests/Services/EmailTemplateProviderTests.cs", "tests/FoodDiary.Modules.EmailTemplates.Infrastructure.Tests/EmailTemplateProviderTests.cs")]
    [InlineData("Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/EmailTemplateProviderTests.cs", "tests/FoodDiary.Modules.EmailTemplates.Infrastructure.Tests/EmailTemplateProviderTests.cs")]
    [InlineData("Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/EmailTemplateInvariantTests.cs", "tests/FoodDiary.Modules.EmailTemplates.Domain.Tests/EmailTemplateInvariantTests.cs")]
    [InlineData("Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/EmailTemplateQueryContractTests.cs", "tests/FoodDiary.Modules.EmailTemplates.Application.Tests/EmailTemplateQueryContractTests.cs")]
    public void TemplateSourcesAndTests_HaveOneOwner(string donor, string owned) {
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot(donor)), $"Obsolete donor source: {donor}");
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "EmailTemplates", owned)), $"Missing EmailTemplates source: {owned}");
    }
}
