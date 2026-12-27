namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class AdminModuleExtractionTests {
    [Theory]
    [InlineData("Application", "FoodDiary.Modules.Admin.Application.csproj")]
    [InlineData("Application.Abstractions", "FoodDiary.Modules.Admin.Application.Abstractions.csproj")]
    [InlineData("Domain", "FoodDiary.Modules.Admin.Domain.csproj")]
    [InlineData("Infrastructure", "FoodDiary.Modules.Admin.Infrastructure.csproj")]
    [InlineData("PersistenceModel", "FoodDiary.Modules.Admin.PersistenceModel.csproj")]
    public void OwnedLayers_HavePhysicalProjects(string folder, string project) {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules", "Admin", folder, project)));
    }

    [Fact]
    public void ImpersonationDomainAndModel_PreserveOneWayOwnership() {
        Assert.Equal(["FoodDiary.Modules.Users.Domain.Contracts"], ProjectReferenceReader.ReadProjectReferences(
            "Modules/Admin/Domain/FoodDiary.Modules.Admin.Domain.csproj"));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain/FoodDiary.Domain.csproj")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Domain/Entities/Admin/AdminImpersonationSession.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/Admin/Domain/Entities/AdminImpersonationSession.cs")));
        string[] references = ProjectReferenceReader.ReadProjectReferences("FoodDiary.Infrastructure/FoodDiary.Infrastructure.csproj");
        Assert.Contains("FoodDiary.Modules.Admin.PersistenceModel", references, StringComparer.Ordinal);
        Assert.DoesNotContain("FoodDiary.Modules.Admin.Infrastructure", references, StringComparer.Ordinal);
        Assert.Contains("ApplyAdminPersistenceModel()", File.ReadAllText(
            ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure/Persistence/FoodDiaryDbContext.cs")), StringComparison.Ordinal);
    }

    [Fact]
    public void ForeignEmailAndUserDomain_StayWithExistingOwners() {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/EmailTemplates/Infrastructure/Persistence/EmailTemplateRepository.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/Users/Domain/Entities/UserRoleAuditEvent.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/EmailTemplates/Application/Commands/UpsertEmailTemplate/UpsertEmailTemplateCommandHandler.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/Users/Application/Commands/UpdateUserByAdministrator/UpdateUserByAdministratorCommandHandler.cs")));
        Assert.Empty(SourceScanner.FindLinePatternViolations(ArchitectureTestPaths.FromRoot("Modules/Admin/Domain"),
            ["class EmailTemplate", "class UserRoleAuditEvent"]));
    }

    [Fact]
    public void RoleAuditReadProjection_LivesWithAdminWithoutMovingUsersDomain() {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.ReadModel.Composition/Admin/AdminUserRoleAuditRepository.cs")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot("FoodDiary.Infrastructure/Persistence/Admin/AdminUserRoleAuditRepository.cs")));
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot("Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.IntegrationTests/Integration/AdminUserRoleAuditRepositoryIntegrationTests.cs")));
        string donor = File.ReadAllText(ArchitectureTestPaths.FromRoot("Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/PersistenceRepositoryCoverageIntegrationTests.cs"));
        Assert.DoesNotContain("CoverAdminUserRoleAuditRepositoryAsync", donor, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Application", "Admin/AdminValidatorTests.cs")]
    [InlineData("Application", "Admin/AdminAchievementDefinitionHandlerTests.cs")]
    [InlineData("Application", "Admin/GetAdminUsersQueryHandlerTests.cs")]
    [InlineData("Application", "Admin/GetCollaborationAuditQueryHandlerTests.cs")]
    [InlineData("Application", "Admin/CreateAdminUserCommandValidatorTests.cs")]
    [InlineData("Domain", "Domain/AdminInvariantTests.cs")]
    public void FocusedTests_LiveOnlyInModuleProjects(string layer, string file) {
        Assert.True(File.Exists(ArchitectureTestPaths.FromRoot($"Modules/Admin/tests/FoodDiary.Modules.Admin.{layer}.Tests/{file}")));
        Assert.False(File.Exists(ArchitectureTestPaths.FromRoot($"tests/FoodDiary.{layer}.Tests/{file}")));
    }

    [Fact]
    public void LegacyApplicationAssemblyIdentity_IsPreserved() {
        string project = File.ReadAllText(ArchitectureTestPaths.FromRoot("Modules/Admin/Application/FoodDiary.Modules.Admin.Application.csproj"));
        Assert.Contains("<AssemblyName>FoodDiary.Application.Admin</AssemblyName>", project, StringComparison.Ordinal);
        string legacy = ArchitectureTestPaths.FromRoot("FoodDiary.Application.Admin");
        Assert.Empty(Directory.Exists(legacy) ? SourceScanner.SourceFiles(legacy) : []);
    }

    [Fact]
    public void AdminApplicationSource_LivesOnlyInExtractedAssembly() {
        string legacyRoot = ArchitectureTestPaths.FromRoot("FoodDiary.Application", "Admin");
        string extractedRoot = ArchitectureTestPaths.FromRoot("Modules", "Admin", "Application");
        Assert.Empty(Directory.Exists(legacyRoot) ? SourceScanner.SourceFiles(legacyRoot) : []);
        Assert.NotEmpty(SourceScanner.SourceFiles(extractedRoot));
    }

    [Fact]
    public void ExtractedAdminAssembly_HasOnlyApprovedProjectReferences() {
        string[] references = ProjectReferenceReader.ReadProjectReferences(
            "Modules/Admin/Application/FoodDiary.Modules.Admin.Application.csproj");
        Assert.Equal(["FoodDiary.Application.Contracts", "FoodDiary.Audit.Contracts", "FoodDiary.Authentication.Contracts", "FoodDiary.Email.Contracts", "FoodDiary.Mediator", "FoodDiary.Modules.Admin.Application.Abstractions", "FoodDiary.Modules.Admin.Contracts", "FoodDiary.Modules.Admin.Domain", "FoodDiary.Modules.Ai.Contracts", "FoodDiary.Modules.AiPromptTemplates.Contracts", "FoodDiary.Modules.Billing.Contracts", "FoodDiary.Modules.Billing.Domain.Contracts", "FoodDiary.Modules.ContentReports.Contracts", "FoodDiary.Modules.ContentReports.Domain.Contracts", "FoodDiary.Modules.DailyAdvices.Contracts", "FoodDiary.Modules.EmailTemplates.Contracts", "FoodDiary.Modules.Gamification.Contracts", "FoodDiary.Modules.Gamification.Domain.Contracts", "FoodDiary.Modules.Identity.Contracts", "FoodDiary.Modules.Lessons.Contracts", "FoodDiary.Modules.Lessons.Domain.Contracts", "FoodDiary.Modules.Users.Access.Contracts", "FoodDiary.Modules.Users.Contracts", "FoodDiary.Modules.Users.Domain.Contracts"], references);
    }

    [Theory]
    [InlineData("FoodDiary.Web.Api/Extensions/ApiServiceCollectionExtensions.cs")]
    [InlineData("FoodDiary.Initializer/Program.cs")]
    public void ExecutableCompositionRoots_RegisterAdminModule(string relativePath) {
        string source = File.ReadAllText(ArchitectureTestPaths.FromRoot(relativePath.Split('/')));
        Assert.Contains("AddAdminModule()", source, StringComparison.Ordinal);
    }
}
