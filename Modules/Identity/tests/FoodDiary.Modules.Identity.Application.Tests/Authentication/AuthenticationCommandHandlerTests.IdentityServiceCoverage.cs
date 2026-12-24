using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

public sealed partial class AuthenticationCommandHandlerTests {
    private static readonly DateTime IdentityCoverageNow = new(2026, 8, 14, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("Anna", "Smith")]
    [InlineData("Anna", null)]
    [InlineData(null, "Smith")]
    public async Task AuthenticateGoogleAsync_NewAccount_MapsGivenAndFamilyNamesSeparately(string? firstName, string? lastName) {
        var repository = new StubUserRepository();
        UserAuthenticationIdentityService service = CreateUserAuthenticationIdentityService(repository);
        var identity = new UserGoogleAuthenticationModel(
            GoogleIssuer, GoogleSubject, "new-google@example.test", FirstName: firstName, LastName: lastName, Locale: "en");

        UserAuthenticationPrincipalModel principal = ResultAssert.Success(
            await service.AuthenticateGoogleAsync(identity, IdentityCoverageNow, CancellationToken.None));

        User created = Assert.Single(repository.Users);
        Assert.Multiple(
            () => Assert.Equal(firstName, created.FirstName),
            () => Assert.Equal(lastName, created.LastName),
            () => Assert.Equal(firstName, principal.User.FirstName),
            () => Assert.Equal(lastName, principal.User.LastName));
    }

    [Theory]
    [InlineData("Annie", "Brown")]
    [InlineData("", "")]
    public async Task AuthenticateGoogleAsync_RepeatLogin_PreservesEditedOrClearedNames(string firstName, string lastName) {
        var repository = new StubUserRepository();
        UserAuthenticationIdentityService service = CreateUserAuthenticationIdentityService(repository);
        var identity = new UserGoogleAuthenticationModel(
            GoogleIssuer, GoogleSubject, "returning-google@example.test", FirstName: "Anna", LastName: "Smith", Locale: "en");
        ResultAssert.Success(await service.AuthenticateGoogleAsync(identity, IdentityCoverageNow, CancellationToken.None));
        User created = Assert.Single(repository.Users);
        created.UpdatePersonalInfo(firstName: firstName, lastName: lastName);

        UserAuthenticationPrincipalModel principal = ResultAssert.Success(
            await service.AuthenticateGoogleAsync(identity, IdentityCoverageNow.AddDays(1), CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(1, repository.AddCallCount),
            () => Assert.Equal(created.Id, principal.UserId),
            () => Assert.Equal(firstName, created.FirstName),
            () => Assert.Equal(lastName, created.LastName),
            () => Assert.Equal(firstName, principal.User.FirstName),
            () => Assert.Equal(lastName, principal.User.LastName));
    }

    [Fact]
    public async Task IdentityService_InactiveAccounts_ReturnInvalidCredentials() {
        var passwordUser = User.Create("inactive-password@example.com", "secret");
        passwordUser.Deactivate(IdentityCoverageNow);
        var googleUser = User.Create("inactive-google@example.com", "secret", hasPassword: false);
        googleUser.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        googleUser.Deactivate(IdentityCoverageNow);
        var principalUser = User.Create("inactive-principal@example.com", "secret");
        principalUser.Deactivate(IdentityCoverageNow);

        Result<UserAuthenticationPrincipalModel> password = await CreateUserAuthenticationIdentityService(
                new StubUserRepository(passwordUser))
            .AuthenticatePasswordAsync(Assert.IsType<string>(passwordUser.Email), "secret", IdentityCoverageNow, CancellationToken.None);
        Result<UserAuthenticationPrincipalModel> google = await CreateUserAuthenticationIdentityService(
                new StubUserRepository(googleUser))
            .AuthenticateGoogleAsync(
                new UserGoogleAuthenticationModel(
                    GoogleIssuer, GoogleSubject, Assert.IsType<string>(googleUser.Email), FirstName: null, LastName: null, Locale: null),
                IdentityCoverageNow,
                CancellationToken.None);
        Result<UserAuthenticationPrincipalModel> principal = await CreateUserAuthenticationIdentityService(
                new StubUserRepository(principalUser))
            .GetAuthenticationPrincipalAsync(principalUser.Id, IdentityCoverageNow, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal("Authentication.InvalidCredentials", ResultAssert.Failure(password).Code),
            () => Assert.Equal("Authentication.InvalidCredentials", ResultAssert.Failure(google).Code),
            () => Assert.Equal("Authentication.InvalidCredentials", ResultAssert.Failure(principal).Code));
    }

    [Fact]
    public async Task IdentityService_GetAuthenticationPrincipalAsync_ForDeletedAccount_ReturnsAccountDeleted() {
        var user = User.Create("deleted-principal@example.com", "secret");
        user.DeleteAccount(IdentityCoverageNow);

        Result<UserAuthenticationPrincipalModel> result = await CreateUserAuthenticationIdentityService(
                new StubUserRepository(user))
            .GetAuthenticationPrincipalAsync(user.Id, IdentityCoverageNow, CancellationToken.None);

        Assert.Equal("Authentication.AccountDeleted", ResultAssert.Failure(result).Code);
    }

    [Fact]
    public void ToAuthenticationPrincipal_ActiveTrialAddsPremiumRoleAndCapsToken() {
        var trialUser = User.Create("trial-principal@example.com", "secret");
        trialUser.StartPremiumTrial(IdentityCoverageNow.AddDays(-1), TimeSpan.FromDays(7));
        var paidUser = User.Create("paid-principal@example.com", "secret");
        paidUser.ReplaceRoles([Role.Create(RoleNames.Premium)]);
        paidUser.StartPremiumTrial(IdentityCoverageNow.AddDays(-1), TimeSpan.FromDays(7));

        UserAuthenticationPrincipalModel trial = UserAuthenticationIdentityService.ToAuthenticationPrincipal(
            trialUser, IdentityCoverageNow);
        UserAuthenticationPrincipalModel paid = UserAuthenticationIdentityService.ToAuthenticationPrincipal(
            paidUser, IdentityCoverageNow);

        Assert.Multiple(
            () => Assert.Contains(RoleNames.Premium, trial.Roles, StringComparer.Ordinal),
            () => Assert.Equal(trialUser.PremiumTrialEndsAtUtc, trial.AccessTokenCapUtc),
            () => Assert.Contains(RoleNames.Premium, paid.Roles, StringComparer.Ordinal),
            () => Assert.Null(paid.AccessTokenCapUtc));
    }
}
