using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class EmailCodeIdentityTests {
    private const string Email = "member@example.test";
    private readonly IEmailLoginAccountStore _accounts = Substitute.For<IEmailLoginAccountStore>();
    private readonly IUserLookupRepository _lookup = Substitute.For<IUserLookupRepository>();
    private readonly IUserWriteRepository _writer = Substitute.For<IUserWriteRepository>();
    private readonly IPasswordHasher _hasher = Substitute.For<IPasswordHasher>();

    [Fact]
    public async Task NewAddress_OnlyRegistersAfterProofAndCreatesAnOrdinaryVerifiedPasswordlessAccount() {
        using var cancellation = new CancellationTokenSource();
        UserAuthenticationIdentityService identity = CreateService();
        UserEmailLoginTargetModel? target = await identity.GetEmailLoginTargetAsync(" Member@Example.test ", cancellation.Token);
        Assert.Equal(new UserEmailLoginTargetModel(Email, Language: null, UserId: null, SecurityVersion: 0), target);
        Assert.Empty(_writer.ReceivedCalls());
        Assert.Empty(_hasher.ReceivedCalls());

        User? saved = null;
        _writer.AddAsync(Arg.Do<User>(user => saved = user), cancellation.Token).Returns(call => call.Arg<User>());
        _hasher.Hash(Arg.Any<string>()).Returns("inaccessible-hash");
        DateTime now = DateTime.UtcNow;
        UserAuthenticationPrincipalModel principal = ResultAssert.Success(
            await identity.AuthenticateEmailCodeAsync(target! with { Language = "ru" }, now, cancellation.Token));

        Assert.NotNull(saved);
        Assert.Equal(saved.Id, principal.UserId);
        Assert.Equal(Email, saved.Email);
        Assert.True(saved.IsEmailConfirmed);
        Assert.False(saved.HasPassword);
        Assert.Equal("inaccessible-hash", saved.Password);
        Assert.Equal("ru", saved.Language);
        Assert.Equal(now, saved.LastLoginAtUtc);
        Assert.Equal(2000d, saved.DailyCalorieTarget);
        Assert.Null(principal.EmailVerificationDelivery);
        Assert.Null(saved.EmailConfirmationTokenHash);
        Assert.Empty(principal.Roles);
        await _accounts.Received(2).FindAsync(Email, cancellation.Token);
        await _accounts.DidNotReceiveWithAnyArgs().LockAsync(default, default);
    }

    [Fact]
    public async Task ReturningOwner_LocksAndRechecksPersistedSecurityBeforeUpdatingOnlyActivity() {
        using var cancellation = new CancellationTokenSource();
        var user = User.Create(Email, "password-hash");
        user.CompleteEmailVerification();
        user.SetLanguage("ru");
        user.LinkGoogleIdentity("issuer", "subject");
        _accounts.FindAsync(Email, cancellation.Token).Returns(Eligible(user.Id) with { Language = "ru" });
        _lookup.GetByIdIncludingDeletedAsync(user.Id, cancellation.Token).Returns(user);
        UserAuthenticationIdentityService identity = CreateService();
        UserEmailLoginTargetModel? target = await identity.GetEmailLoginTargetAsync(" Member@Example.test ", cancellation.Token);
        Assert.Equal(new UserEmailLoginTargetModel(Email, "ru", user.Id, user.SecurityVersion), target);
        _accounts.ClearReceivedCalls();

        DateTime now = DateTime.UtcNow;
        UserAuthenticationPrincipalModel principal = ResultAssert.Success(
            await identity.AuthenticateEmailCodeAsync(target! with { Language = "en" }, now, cancellation.Token));

        Assert.Equal(user.Id, principal.UserId);
        Assert.Equal("ru", user.Language);
        Assert.Equal("password-hash", user.Password);
        Assert.True(user.HasPassword);
        Assert.Equal("subject", user.GoogleSubject);
        Assert.Equal(now, user.LastLoginAtUtc);
        Assert.Empty(_hasher.ReceivedCalls());
        Received.InOrder(() => {
            _ = _accounts.LockAsync(user.Id, cancellation.Token);
            _ = _accounts.FindAsync(Email, cancellation.Token);
            _ = _lookup.GetByIdIncludingDeletedAsync(user.Id, cancellation.Token);
            _ = _writer.UpdateAsync(user, cancellation.Token);
        });
    }

    [Theory]
    [InlineData("unconfirmed")]
    [InlineData("inactive")]
    [InlineData("deleted")]
    [InlineData("password-change")]
    [InlineData("administrative")]
    public async Task IneligibleOwner_ReservesAddressButCannotRequestOrUseProof(string restriction) {
        EmailLoginAccount owner = Eligible(UserId.New());
        _accounts.FindAsync(Email, Arg.Any<CancellationToken>()).Returns(restriction switch {
            "unconfirmed" => owner with { IsEmailConfirmed = false },
            "inactive" => owner with { IsActive = false },
            "deleted" => owner with { IsDeleted = true },
            "password-change" => owner with { MustChangePassword = true },
            "administrative" => owner with { HasAdministrativeAccess = true },
            _ => throw new ArgumentOutOfRangeException(nameof(restriction)),
        });
        UserAuthenticationIdentityService identity = CreateService();
        Assert.Null(await identity.GetEmailLoginTargetAsync(Email));
        Assert.Equal(AuthenticationErrors.InvalidCredentials, ResultAssert.Failure(
            await identity.AuthenticateEmailCodeAsync(new UserEmailLoginTargetModel(Email, "en", owner.Id, 0), DateTime.UtcNow)));
        Assert.Empty(_writer.ReceivedCalls());
        Assert.Empty(_lookup.ReceivedCalls());
    }

    [Theory]
    [InlineData("same-mailbox-new-owner")]
    [InlineData("security-version")]
    [InlineData("owner-disappeared")]
    [InlineData("concurrent-registration")]
    [InlineData("invalid-email")]
    public async Task ChangedAddressBinding_RejectsProofWithoutRegisteringOrLinking(string scenario) {
        EmailLoginAccount owner = Eligible(UserId.New());
        UserAuthenticationIdentityService identity = CreateService();
        var proof = new UserEmailLoginTargetModel(Email, "en", owner.Id, 0);
        _accounts.FindAsync(Email, Arg.Any<CancellationToken>()).Returns(scenario switch {
            "same-mailbox-new-owner" => Eligible(UserId.New()),
            "security-version" => owner with { SecurityVersion = 1 },
            "owner-disappeared" => null,
            _ => owner,
        });
        if (scenario is "concurrent-registration") {
            proof = proof with { UserId = null };
        } else if (scenario is "invalid-email") {
            proof = proof with { Email = "invalid" };
        }

        Assert.Equal(AuthenticationErrors.InvalidCredentials, ResultAssert.Failure(
            await identity.AuthenticateEmailCodeAsync(proof, DateTime.UtcNow)));
        Assert.Empty(_lookup.ReceivedCalls());
        Assert.Empty(_writer.ReceivedCalls());
        Assert.Empty(_hasher.ReceivedCalls());
    }

    private static EmailLoginAccount Eligible(UserId id) => new(id, "en", 0, IsActive: true, IsDeleted: false,
        IsEmailConfirmed: true, MustChangePassword: false, HasAdministrativeAccess: false);

    private UserAuthenticationIdentityService CreateService() =>
        new(_lookup, _writer, Substitute.For<IUserGoogleIdentityRepository>(), _hasher, Substitute.For<IUserPremiumActivationService>(),
            Substitute.For<IUserCalendarAchievementEvaluationRequest>(), Substitute.For<IUserFacebookIdentityRepository>(), _accounts);
}
