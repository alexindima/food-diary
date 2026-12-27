using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Testing;
using FoodDiary.Modules.Users.Application.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Application.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Application.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Application.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Application.Commands.StartUserPremiumTrial;
using FoodDiary.Modules.Users.Application.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Application.Queries.GetUserBillingProfile;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.StartUserPremiumTrial;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserBillingServiceTests {
    private static readonly DateTime Now = new(2026, 8, 12, 10, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(true, false, true)]
    [InlineData(false, false, false)]
    [InlineData(true, true, false)]
    [InlineData(false, true, false)]
    public async Task BillingProfileQuery_UsesPersistedAccessStateAndForwardsCancellation(bool active, bool deleted, bool accessible) {
        User trackedUser = CreateUser();
        IUserLookupRepository trackedReader = CreateReader(trackedUser);
        IUserBillingProfileReadModelRepository reader = Substitute.For<IUserBillingProfileReadModelRepository>();
        using var cancellation = new CancellationTokenSource();
        var model = new UserBillingProfileModel(trackedUser.Id, "persisted@example.com", active, deleted, HasPaidPremium: false, PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null);
        reader.GetBillingProfileIncludingDeletedAsync(trackedUser.Id, cancellation.Token).Returns(model);
        ISender sender = CreateService(trackedReader, billingProfileReader: reader);

        Result<UserBillingProfileModel> result = await sender.Send(new GetUserBillingProfileQuery(trackedUser.Id), cancellation.Token);

        if (accessible) {
            Assert.Same(model, ResultAssert.Success(result));
        } else {
            ResultAssert.Failure(result, AuthenticationErrors.InvalidToken.Code);
        }
        await trackedReader.DidNotReceiveWithAnyArgs().GetByIdAsync(default, default);
        await reader.Received(1).GetBillingProfileIncludingDeletedAsync(trackedUser.Id, cancellation.Token);
    }

    [Fact]
    public async Task GetAccessibleProfileAsync_MapsBillingOwnedView() {
        User user = CreateUser();
        user.ReplaceRoles([Role.Create(RoleNames.Premium)]);
        user.StartPremiumTrial(Now, TimeSpan.FromDays(7));
        IUserLookupRepository reader = CreateReader(user);
        ISender service = CreateService(reader);

        Result<UserBillingProfileModel> result = await service.Send(new GetUserBillingProfileQuery(UserId: user.Id), CancellationToken.None);

        UserBillingProfileModel profile = ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(user.Id, profile.UserId),
            () => Assert.Equal(user.Email, profile.Email),
            () => Assert.True(profile.HasPaidPremium),
            () => Assert.Equal(Now, profile.PremiumTrialStartedAtUtc),
            () => Assert.Equal(Now.AddDays(7), profile.PremiumTrialEndsAtUtc));
    }

    [Fact]
    public async Task GetAccessibleProfileAsync_WhenUserDeleted_ReturnsInvalidToken() {
        User user = CreateUser();
        user.DeleteAccount(Now);
        ISender service = CreateService(CreateReader(user));

        Result<UserBillingProfileModel> result = await service.Send(new GetUserBillingProfileQuery(UserId: user.Id), CancellationToken.None);

        ResultAssert.Failure(result, AuthenticationErrors.InvalidToken.Code);
    }

    [Fact]
    public async Task GetProfileIncludingDeletedAsync_ReturnsDeletedProjection() {
        User user = CreateUser();
        user.DeleteAccount(Now);
        IUserLookupRepository trackedReader = CreateReader(CreateUser());
        IUserBillingProfileReadModelRepository reader = Substitute.For<IUserBillingProfileReadModelRepository>();
        var expected = new UserBillingProfileModel(user.Id, user.Email, IsActive: false, IsDeleted: true,
            HasPaidPremium: false, PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null);
        reader.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None).Returns(expected);
        ISender service = CreateService(trackedReader, billingProfileReader: reader);

        UserBillingProfileModel? result = await service.Send(new GetUserBillingProfileIncludingDeletedQuery(UserId: user.Id), CancellationToken.None);

        Assert.Same(expected, result);
        await trackedReader.DidNotReceiveWithAnyArgs().GetByIdIncludingDeletedAsync(default, default);
    }

    [Fact]
    public async Task StartPremiumTrialAsync_MutatesInsideUsersBoundaryAndPersists() {
        User user = CreateUser();
        user.SetEmailConfirmed(isConfirmed: true);
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        ISender service = CreateService(CreateReader(user), writer);

        Result<UserBillingProfileModel> result = await service.Send(new StartUserPremiumTrialCommand(UserId: user.Id, StartedAtUtc: Now, Duration: TimeSpan.FromDays(7)), CancellationToken.None);

        UserBillingProfileModel profile = ResultAssert.Success(result);
        Assert.Equal(Now.AddDays(7), profile.PremiumTrialEndsAtUtc);
        await writer.Received(1).UpdateAsync(user, CancellationToken.None);
    }

    [Fact]
    public async Task StartPremiumTrialAsync_WhenEmailIsUnconfirmed_RejectsWithoutWriting() {
        User user = CreateUser();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        ISender service = CreateService(CreateReader(user), writer);

        Result<UserBillingProfileModel> result = await service.Send(
            new StartUserPremiumTrialCommand(user.Id, Now, TimeSpan.FromDays(7)), CancellationToken.None);

        ResultAssert.Failure(result, UserErrors.EmailRequired.Code);
        Assert.Multiple(
            () => Assert.Null(user.PremiumTrialStartedAtUtc),
            () => Assert.Null(user.PremiumTrialEndsAtUtc));
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }

    [Fact]
    public async Task StartPremiumTrialAsync_WhenTelegramUserHasNoEmail_PreservesTrialAccess() {
        var user = User.CreateTelegram(123456789, "inaccessible-password-hash");
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        ISender service = CreateService(CreateReader(user), writer);

        Result<UserBillingProfileModel> result = await service.Send(
            new StartUserPremiumTrialCommand(user.Id, Now, TimeSpan.FromDays(7)), CancellationToken.None);

        Assert.Equal(Now.AddDays(7), ResultAssert.Success(result).PremiumTrialEndsAtUtc);
        await writer.Received(1).UpdateAsync(user, CancellationToken.None);
    }

    [Fact]
    public async Task StartPremiumTrialAsync_WhenLegacyTelegramLinkIsUnverified_RequiresConfirmation() {
        User user = CreateUser();
        user.LinkTelegram(123456789);
        user.SetEmailConfirmed(isConfirmed: true);
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        ISender service = CreateService(CreateReader(user), writer);

        Result<UserBillingProfileModel> result = await service.Send(
            new StartUserPremiumTrialCommand(user.Id, Now, TimeSpan.FromDays(7)), CancellationToken.None);

        ResultAssert.Failure(result, UserErrors.TelegramTrialLinkUnverified.Code);
        Assert.Null(user.PremiumTrialStartedAtUtc);
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }

    [Fact]
    public async Task StartPremiumTrialAsync_WhenUserIsMissing_ReturnsAccessFailureWithoutWriting() {
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        ISender service = CreateService(Substitute.For<IUserLookupRepository>(), writer);

        Result<UserBillingProfileModel> result = await service.Send(new StartUserPremiumTrialCommand(UserId: UserId.New(), StartedAtUtc: Now, Duration: TimeSpan.FromDays(7)), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }

    [Fact]
    public async Task EnsureCanAccessAsync_ReturnsPolicyResult() {
        User user = CreateUser();
        ISender accessibleService = CreateService(CreateReader(user));
        ISender missingService = CreateService(Substitute.For<IUserLookupRepository>());

        Error? accessible = await accessibleService.Send(new CheckUserAccessQuery(UserId: user.Id), CancellationToken.None);
        Error? missing = await missingService.Send(new CheckUserAccessQuery(UserId: UserId.New()), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Null(accessible),
            () => Assert.Equal("Authentication.InvalidToken", missing?.Code));
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task AdminRoleEdit_DoesNotRemoveOrConvertAPaidRoleAsync(bool submittedPremium, bool hasManualGrant) {
        User user = CreateUser();
        DateTime paidEnd = Now.AddDays(10);
        DateTime? manualEnd = hasManualGrant ? Now.AddDays(20) : null;
        if (hasManualGrant) {
            user.SetManualPremiumGrant(manualEnd, "Support");
        }
        var premium = Role.Create(RoleNames.Premium);
        var support = Role.Create(RoleNames.Support);
        user.ReplaceRoles([premium]);
        user.SetPremiumAccessEnd(paidEnd);
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        lookup.GetByIdIncludingDeletedAsync(user.Id, CancellationToken.None).Returns(user);
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        IUserRoleCatalogService roles = Substitute.For<IUserRoleCatalogService>();
        roles.GetRolesByNamesAsync(Arg.Any<IReadOnlyList<string>>(), CancellationToken.None)
            .Returns(call => new[] { premium, support }.Where(role =>
                call.Arg<IReadOnlyList<string>>().Contains(role.Name, StringComparer.Ordinal)).ToArray());
        IUserSubscriptionActivation subscriptions = Substitute.For<IUserSubscriptionActivation>();
        subscriptions.ReconcileAsync(user.Id, submittedPremium, paidEnd, CancellationToken.None)
            .Returns(new UserSubscriptionAccess(Granted: true, paidEnd));
        var handler = new UpdateUserByAdministratorCommandHandler(lookup, writer, roles, Substitute.For<IUserSessionRevocationService>(),
            new UserPremiumActivationService(subscriptions, roles),
            Substitute.For<IUserCalendarAchievementEvaluationRequest>());
        var update = new UserAdminUpdateModel(user.Id, IsActive: true, IsEmailConfirmed: null,
            Roles: submittedPremium ? [RoleNames.Premium, RoleNames.Support] : [RoleNames.Support],
            Language: "en", AiInputTokenLimit: null, AiOutputTokenLimit: null, ActorUserId: UserId.New(), UpdatedAtUtc: Now);

        UserAdminReadModel result = ResultAssert.Success(
            await handler.Handle(new UpdateUserByAdministratorCommand(update), CancellationToken.None));

        Assert.Contains(RoleNames.Premium, result.Roles, StringComparer.Ordinal);
        Assert.Contains(RoleNames.Support, result.Roles, StringComparer.Ordinal);
        Assert.Equal(paidEnd, user.PremiumAccessEndsAtUtc);
        Assert.Equal(manualEnd, user.ManualPremiumEndsAtUtc);
        await writer.Received(1).UpdateAsync(user, Arg.Is<IReadOnlyCollection<UserRoleAuditEvent>>(items =>
            items.Count == 1 && items.Single().RoleName == RoleNames.Support), CancellationToken.None);
    }

    [Fact]
    public async Task PremiumRoleMethods_DelegateByUserId() {
        IUserRoleMembershipService roles = Substitute.For<IUserRoleMembershipService>();
        ISender service = CreateService(Substitute.For<IUserLookupRepository>(), roleMembershipService: roles);
        var userId = UserId.New();

        await service.Send(new EnsureUserPremiumRoleCommand(UserId: userId), CancellationToken.None);
        await service.Send(new RemoveUserPremiumRoleCommand(UserId: userId), CancellationToken.None);

        await roles.Received(1).EnsureRoleAsync(userId, RoleNames.Premium, CancellationToken.None);
        await roles.Received(1).RemoveRoleAsync(userId, RoleNames.Premium, CancellationToken.None);
    }

    private static ISender CreateService(
        IUserLookupRepository reader,
        IUserWriteRepository? writer = null,
        IUserRoleMembershipService? roleMembershipService = null,
        IUserBillingProfileReadModelRepository? billingProfileReader = null) {
        IUserPremiumTrialStore trials = Substitute.For<IUserPremiumTrialStore>();
        trials.TryRedeemTelegramAsync(Arg.Any<long>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        return RequestTestSender.Create(
            new GetUserBillingProfileQueryHandler(billingProfileReader ?? reader as IUserBillingProfileReadModelRepository ?? Substitute.For<IUserBillingProfileReadModelRepository>(), trials),
            new GetUserBillingProfileIncludingDeletedQueryHandler(billingProfileReader ?? Substitute.For<IUserBillingProfileReadModelRepository>()),
            new StartUserPremiumTrialCommandHandler(reader, writer ?? Substitute.For<IUserWriteRepository>(), trials),
            new EnsureUserPremiumRoleCommandHandler(roleMembershipService ?? Substitute.For<IUserRoleMembershipService>()),
            new RemoveUserPremiumRoleCommandHandler(roleMembershipService ?? Substitute.For<IUserRoleMembershipService>()),
            new CheckUserAccessQueryHandler(reader as ICurrentUserAccessService ?? MissingAccessService()));
    }

    private static IUserLookupRepository CreateReader(User user) {
        IUserLookupRepository reader = Substitute.For<IUserLookupRepository, IUserBillingProfileReadModelRepository, ICurrentUserAccessService>();
        reader.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        reader.GetByIdIncludingDeletedAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        ((IUserBillingProfileReadModelRepository)reader).GetBillingProfileIncludingDeletedAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(new UserBillingProfileModel(user.Id, user.Email, user.IsActive, user.DeletedAt is not null,
                user.HasRole(RoleNames.Premium), user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, user.IsEmailConfirmed));
        ((ICurrentUserAccessService)reader).EnsureCanAccessAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(user.IsActive && user.DeletedAt is null ? null : AuthenticationErrors.InvalidToken);
        return reader;
    }

    private static ICurrentUserAccessService MissingAccessService() {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(AuthenticationErrors.InvalidToken);
        return service;
    }

    private static User CreateUser() => User.Create("billing-boundary@example.com", "hash");
}
