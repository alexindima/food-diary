using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.Marketing.Contracts.Commands.RecordPremiumConversion;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Authentication.Contracts.Authentication.Abstractions;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application.Common;

namespace FoodDiary.ArchitectureTests;

[ExcludeFromCodeCoverage]
public sealed class UsersIdentityContractAssemblyTests {
    [Theory]
    [InlineData(typeof(ICurrentUserAccessService), "FoodDiary.Modules.Users.Access.Contracts")]
    [InlineData(typeof(CurrentUserAccessResolver), "FoodDiary.Modules.Users.Access.Contracts")]
    [InlineData(typeof(UserIdParser), "FoodDiary.Modules.Users.Access.Contracts")]
    [InlineData(typeof(IUserProfileReadService), "FoodDiary.Modules.Users.Application")]
    [InlineData(typeof(IUserLanguageReadService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserClientGoalsReadService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserEmailRecipientReader), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserCalendarProfileReadService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserDiaryGoalsReadService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserNotificationProfileReadService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserNotificationProfileService), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserAccessTokenSecurityReader), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(UserErrors), "FoodDiary.Modules.Users.Contracts")]
    [InlineData(typeof(IUserRepository), "FoodDiary.Modules.Users.Application.Abstractions")]
    [InlineData(typeof(IUserRoleCatalogService), "FoodDiary.Modules.Users.Application.Abstractions")]
    [InlineData(typeof(IUserAdminReadModelRepository), "FoodDiary.Modules.Users.Application.Abstractions")]
    [InlineData(typeof(IPasswordHasher), "FoodDiary.Authentication.Contracts")]
    [InlineData(typeof(IEmailTemplateRepository), "FoodDiary.Modules.EmailTemplates.Application.Abstractions")]
    [InlineData(typeof(IEmailTemplateProvider), "FoodDiary.Modules.EmailTemplates.Application.Abstractions")]
    [InlineData(typeof(IAdminUserRoleAuditRepository), "FoodDiary.Modules.Admin.Application.Abstractions")]
    [InlineData(typeof(RecordPremiumConversionCommand), "FoodDiary.Modules.Marketing.Contracts")]
    [InlineData(typeof(DietologistRequiredIdParser), "FoodDiary.Modules.Dietologist.Application")]
    [InlineData(typeof(DietologistEnumValueParser), "FoodDiary.Modules.Dietologist.Application")]
    [InlineData(typeof(IAdminSsoCodeStore), "FoodDiary.Authentication.Contracts")]
    public void ExistingSourceContracts_ResolveToTheirOwner(Type type, string expectedAssembly) {
        Assert.Equal(expectedAssembly, type.Assembly.GetName().Name);
    }
}
