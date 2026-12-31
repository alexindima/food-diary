using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientGoals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationByToken;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClients;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologistRelationship;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;
using FoodDiary.Modules.Dietologist.Application.Services;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;

using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public partial class DietologistFeatureTests {
    private static readonly DietologistPermissionsInput AllPermissions = new(ShareMeals: true, ShareStatistics: true, ShareWeight: true, ShareWaist: true, ShareGoals: true, ShareHydration: true);
    private static readonly DietologistPermissions AllDomainPermissions = new(ShareMeals: true, ShareStatistics: true, ShareWeight: true, ShareWaist: true, ShareGoals: true, ShareHydration: true);

    private static User CreateUser(UserId? id = null, string email = "user@example.com") {
        var user = User.Create(email, "hashed-password");
        user.SetEmailConfirmed(isConfirmed: true);
        if (id is not null) {
            typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, id);
        }

        return user;
    }

    private static User CreateDeletedUser(UserId id, string email = "deleted@example.com") {
        User user = CreateUser(id, email);
        user.MarkDeleted(DateTime.UtcNow);
        return user;
    }

    private static DietologistInvitation CreatePendingInvitation(
        UserId clientId, string email = "diet@example.com", string tokenHash = "hash",
        DietologistPermissions? permissions = null) {
        var invitation = DietologistInvitation.Create(
            clientId, email, tokenHash,
            DateTime.UtcNow.AddDays(7),
            permissions ?? AllDomainPermissions);

        SetInvitationProfile(invitation, client: CreateUser(clientId, "client@example.com"));

        return invitation;
    }

    private static DietologistInvitation CreateAcceptedInvitation(
        UserId clientId, UserId dietologistId,
        DietologistPermissions? permissions = null) {
        DietologistInvitation invitation = CreatePendingInvitation(clientId, permissions: permissions);
        invitation.Accept(dietologistId);
        return invitation;
    }

    private static DashboardSnapshotModel CreateDashboardSnapshot() {
        DateTime date = DateTime.UtcNow;
        return new DashboardSnapshotModel(
            date,
            date,
            DailyGoal: 2000,
            WeeklyCalorieGoal: 14000,
            new DashboardStatisticsModel(
                TotalCalories: 1200,
                AverageProteins: 80,
                AverageFats: 40,
                AverageCarbs: 150,
                AverageFiber: 20,
                ProteinGoal: null,
                FatGoal: null,
                CarbGoal: null,
                FiberGoal: null),
            [new DailyCaloriesModel(date, 1200)],
            new DashboardWeightModel(new WeightPointModel(date, 72), Previous: null, 70),
            new DashboardWaistModel(new WaistPointModel(date, 82), Previous: null, 80),
            new DashboardMealsModel([], 2),
            Hydration: null);
    }

    private static INotificationUserContextService CreateRefreshContext() {
        INotificationUserContextService context = Substitute.For<INotificationUserContextService>();
        context.GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => Result.Success(new NotificationUserContext(call.Arg<UserId>(), HasPassword: true, Language: null)));
        return context;
    }

    [Fact]
    public async Task DietologistUserContextService_FindByIdAsync_ReturnsProfile() {
        var user = User.Create("dietologist-context@example.com", "hash");
        UserDietologistProfileModel profile = ToDietologistProfile(user);
        IUserDietologistProfileReadService userLookupService = Substitute.For<IUserDietologistProfileReadService>();
        userLookupService.FindByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(profile);
        var service = new DietologistUserContextService(
            Substitute.For<ICurrentUserAccessService>(),
            userLookupService,
            Substitute.For<IUserClientGoalsReadService>());

        UserDietologistProfileModel? result = await service.FindByIdAsync(user.Id, CancellationToken.None);

        Assert.Same(profile, result);
    }

    [Fact]
    public async Task DietologistUserContextService_GetUserEmailAndModelById_ReturnsLookupResults() {
        var user = User.Create("dietologist-context-model@example.com", "hash");
        UserDietologistProfileModel profile = ToDietologistProfile(user);
        IUserDietologistProfileReadService userLookupService = Substitute.For<IUserDietologistProfileReadService>();
        userLookupService.FindByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(profile);
        IUserClientGoalsReadService clientGoalsReadService = Substitute.For<IUserClientGoalsReadService>();
        clientGoalsReadService.GetClientGoalsAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Result.Success(ToClientGoals(user)));
        clientGoalsReadService.GetClientGoalsAsync(Arg.Is<UserId>(id => id != user.Id), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<UserClientGoalsModel>(AuthenticationErrors.InvalidToken));
        var service = new DietologistUserContextService(
            Substitute.For<ICurrentUserAccessService>(),
            userLookupService,
            clientGoalsReadService);

        string? email = await service.GetUserEmailByIdAsync(user.Id, CancellationToken.None);
        Result<UserClientGoalsModel> model = await service.GetGoalsByIdAsync(user.Id, CancellationToken.None);
        Result<UserClientGoalsModel> missing = await service.GetGoalsByIdAsync(UserId.New(), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(user.Email, email),
            () => ResultAssert.Success(model),
            () => Assert.Equal(user.DailyCalorieTarget, model.Value.DailyCalorieTarget),
            () => ResultAssert.Failure(missing, "Dietologist.AccessDenied"));
    }

    private static InviteDietologistCommandHandler CreateInviteHandler(
        IDietologistInvitationCreationRepository? invitationRepository = null,
        IDietologistUserContextService? userRepository = null,
        IPasswordHasher? passwordHasher = null,
        IDietologistEmailSender? emailSender = null,
        INotificationRepository? notificationRepository = null,
        INotificationPusher? notificationPusher = null,
        TimeProvider? dateTimeProvider = null) {
        INotificationRepository resolvedNotificationRepository = notificationRepository ?? new InMemoryNotificationRepository();
        return new(
            invitationRepository ?? new InMemoryInvitationRepository(),
            userRepository ?? new InMemoryUserRepository(),
            passwordHasher ?? new StubPasswordHasher(),
            emailSender ?? new FakeEmailSender(),
            new InMemoryNotificationWriter(resolvedNotificationRepository, new FakeWebPushNotificationSender()),
            new NotificationClientRefreshService(
                resolvedNotificationRepository,
                notificationPusher ?? new FakeNotificationPusher(),
                CreateRefreshContext()),
            new ImmediatePostCommitActionQueue(),
            dateTimeProvider ?? new StubDateTimeProvider());
    }

    private static AcceptInvitationCommandHandler CreateAcceptHandler(
        IDietologistInvitationCreationRepository? invitationRepository = null,
        IDietologistUserContextService? userRepository = null,
        IDietologistRoleGrant? userRoleMembershipService = null,
        IPasswordHasher? passwordHasher = null,
        INotificationRepository? notificationRepository = null,
        INotificationPusher? notificationPusher = null,
        IWebPushNotificationSender? webPushNotificationSender = null) {
        INotificationRepository resolvedNotificationRepository = notificationRepository ?? new InMemoryNotificationRepository();
        IDietologistUserContextService resolvedUserContext = userRepository ?? new InMemoryUserRepository();
        return new(
            invitationRepository ?? new InMemoryInvitationRepository(),
            resolvedUserContext,
            userRoleMembershipService ?? new RecordingUserRoleMembershipService(),
            passwordHasher ?? new StubPasswordHasher(),
            new InMemoryNotificationWriter(resolvedNotificationRepository, webPushNotificationSender ?? new FakeWebPushNotificationSender()),
            new NotificationClientRefreshService(
                resolvedNotificationRepository,
                notificationPusher ?? new FakeNotificationPusher(),
                CreateRefreshContext()),
            new ImmediatePostCommitActionQueue());
    }

    private static AcceptInvitationForCurrentUserCommandHandler CreateAcceptCurrentUserHandler(
        IDietologistInvitationCreationRepository? invitationRepository = null,
        IDietologistUserContextService? userRepository = null,
        IDietologistRoleGrant? userRoleMembershipService = null,
        INotificationRepository? notificationRepository = null,
        INotificationPusher? notificationPusher = null,
        IWebPushNotificationSender? webPushNotificationSender = null) {
        INotificationRepository resolvedNotificationRepository = notificationRepository ?? new InMemoryNotificationRepository();
        IDietologistUserContextService resolvedUserContext = userRepository ?? new InMemoryUserRepository();
        return new(
            invitationRepository ?? new InMemoryInvitationRepository(),
            resolvedUserContext,
            userRoleMembershipService ?? new RecordingUserRoleMembershipService(),
            new InMemoryNotificationWriter(resolvedNotificationRepository, webPushNotificationSender ?? new FakeWebPushNotificationSender()),
            new NotificationClientRefreshService(
                resolvedNotificationRepository,
                notificationPusher ?? new FakeNotificationPusher(),
                CreateRefreshContext()),
            new ImmediatePostCommitActionQueue());
    }

    private static DeclineInvitationCommandHandler CreateDeclineHandler(
        IDietologistInvitationCreationRepository? invitationRepository = null,
        IPasswordHasher? passwordHasher = null,
        INotificationRepository? notificationRepository = null,
        INotificationPusher? notificationPusher = null,
        IWebPushNotificationSender? webPushNotificationSender = null) {
        INotificationRepository resolvedNotificationRepository = notificationRepository ?? new InMemoryNotificationRepository();
        return new(
            invitationRepository ?? new InMemoryInvitationRepository(),
            passwordHasher ?? new StubPasswordHasher(),
            new InMemoryNotificationWriter(resolvedNotificationRepository, webPushNotificationSender ?? new FakeWebPushNotificationSender()),
            new NotificationClientRefreshService(
                resolvedNotificationRepository,
                notificationPusher ?? new FakeNotificationPusher(),
                CreateRefreshContext()),
            new ImmediatePostCommitActionQueue());
    }

    private static DeclineInvitationForCurrentUserCommandHandler CreateDeclineCurrentUserHandler(
        IDietologistInvitationCreationRepository? invitationRepository = null,
        IDietologistUserContextService? userRepository = null,
        INotificationRepository? notificationRepository = null,
        INotificationPusher? notificationPusher = null,
        IWebPushNotificationSender? webPushNotificationSender = null) {
        INotificationRepository resolvedNotificationRepository = notificationRepository ?? new InMemoryNotificationRepository();
        return new(
            invitationRepository ?? new InMemoryInvitationRepository(),
            userRepository ?? new InMemoryUserRepository(),
            new InMemoryNotificationWriter(resolvedNotificationRepository, webPushNotificationSender ?? new FakeWebPushNotificationSender()),
            new NotificationClientRefreshService(
                resolvedNotificationRepository,
                notificationPusher ?? new FakeNotificationPusher(),
                CreateRefreshContext()),
            new ImmediatePostCommitActionQueue());
    }

    private static CreateRecommendationCommandHandler CreateRecommendationHandler(
        InMemoryInvitationRepository? invitationRepository = null,
        IRecommendationWriteRepository? recommendationRepository = null,
        IDietologistUserContextService? userRepository = null,
        IRecommendationReadModelRepository? readModels = null) {
        invitationRepository ??= new InMemoryInvitationRepository();
        return new(
            invitationRepository, invitationRepository,
            recommendationRepository ?? new InMemoryRecommendationRepository(),
            userRepository ?? new InMemoryUserRepository(),
            readModels ?? new InMemoryRecommendationRepository());
    }

    // InviteDietologist

    private static GetInvitationForCurrentUserQueryHandler CreateGetInvitationForCurrentUserHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        IDietologistUserContextService? userContextService = null) {
        IDietologistUserContextService users = userContextService ?? new InMemoryUserRepository();
        return new(invitationRepository ?? new InMemoryInvitationRepository(), users, TimeProvider.System, users);
    }

    private static GetInvitationByTokenQueryHandler CreateGetInvitationByTokenHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        IDietologistUserContextService? userContextService = null) {
        IDietologistUserContextService users = userContextService ?? new InMemoryUserRepository();
        return new(invitationRepository ?? new InMemoryInvitationRepository(), users, TimeProvider.System, users);
    }

    private static GetMyDietologistQueryHandler CreateGetMyDietologistHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(invitationRepository ?? new InMemoryInvitationRepository(), currentUserAccessService ?? new InMemoryUserRepository());

    private static GetMyClientsQueryHandler CreateGetMyClientsHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(
            CreateDietologistInvitationReadService(
            invitationRepository ?? new InMemoryInvitationRepository(),
            Substitute.For<IDietologistUserContextService>(),
            currentUserAccessService ?? new InMemoryUserRepository()),
            currentUserAccessService ?? new InMemoryUserRepository());

    private static GetMyDietologistRelationshipQueryHandler CreateGetMyDietologistRelationshipHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(
            CreateDietologistInvitationReadService(
            invitationRepository ?? new InMemoryInvitationRepository(),
            Substitute.For<IDietologistUserContextService>(),
            currentUserAccessService ?? new InMemoryUserRepository()),
            currentUserAccessService ?? new InMemoryUserRepository());

    private static IDietologistInvitationReadService CreateDietologistInvitationReadService(
        IDietologistInvitationReadModelRepository invitationRepository,
        IDietologistUserContextService userContextService,
        ICurrentUserAccessService currentUserAccessService) =>
        new DietologistInvitationReadService(invitationRepository, currentUserAccessService, TimeProvider.System);

    private static GetDietologistClientDashboardQueryHandler CreateGetClientDashboardHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        IDashboardSnapshotBuilder? snapshotBuilder = null,
        InMemoryUserRepository? userRepository = null,
        IAuditEntryWriter? auditWriter = null,
        IUnitOfWork? unitOfWork = null) =>
        new(
            new DietologistDashboardAccessService(invitationRepository ?? new InMemoryInvitationRepository()),
            snapshotBuilder ?? new ThrowingDashboardSnapshotBuilder(),
            auditWriter ?? Substitute.For<IAuditEntryWriter>(),
            unitOfWork ?? Substitute.For<IUnitOfWork>(),
            userRepository ?? new InMemoryUserRepository());

    private static GetClientGoalsQueryHandler CreateGetClientGoalsHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        InMemoryUserRepository? userRepository = null) =>
        new(invitationRepository ?? new InMemoryInvitationRepository(),
            userRepository ?? new InMemoryUserRepository(),
            userRepository ?? new InMemoryUserRepository());

    private static GetMyRecommendationsQueryHandler CreateGetMyRecommendationsHandler(
        IRecommendationReadModelRepository? recommendationRepository = null,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(recommendationRepository ?? new InMemoryRecommendationRepository(),
            currentUserAccessService ?? new InMemoryUserRepository());

    private static GetRecommendationsForClientQueryHandler CreateGetRecommendationsForClientHandler(
        IDietologistInvitationReadModelRepository? invitationRepository = null,
        IRecommendationReadModelRepository? recommendationRepository = null,
        ICurrentUserAccessService? currentUserAccessService = null) =>
        new(invitationRepository ?? new InMemoryInvitationRepository(),
            recommendationRepository ?? new InMemoryRecommendationRepository(),
            currentUserAccessService ?? new InMemoryUserRepository());

    [Fact]
    public async Task DietologistInvitationReadService_GetForCurrentUser_WhenEmailLookupFails_ReturnsFailure() {
        var service = new GetInvitationForCurrentUserQueryHandler(new InMemoryInvitationRepository(), new InMemoryUserRepository(), TimeProvider.System, new InMemoryUserRepository());

        Result<DietologistInvitationForCurrentUserModel> result = await service.Handle(new GetInvitationForCurrentUserQuery(UserId.New().Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task DietologistInvitationReadService_GetByToken_WithEmptyInvitationId_ReturnsFailure() {
        var service = new GetInvitationByTokenQueryHandler(new InMemoryInvitationRepository(), new InMemoryUserRepository(), TimeProvider.System, new InMemoryUserRepository());

        Result<InvitationModel> result = await service.Handle(new GetInvitationByTokenQuery(UserId.New().Value, Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryInvitationRepository :
        IDietologistInvitationCreationRepository, IDietologistInvitationReadRepository, IDietologistInvitationReadModelRepository {
        public Task<DietologistInvitation?> GetForResponseAsync(DietologistInvitationId id, CancellationToken cancellationToken) =>
            GetByIdAsync(id, asTracking: true, cancellationToken);

        public async Task<DietologistInvitationStatus?> PrepareForInvitationAsync(
            UserId clientUserId, DateTime nowUtc, CancellationToken cancellationToken) {
            IReadOnlyList<DietologistInvitation> rows = await GetOpenForUpdateAsync(clientUserId, cancellationToken).ConfigureAwait(false);
            return rows.FirstOrDefault(i => i.Status == DietologistInvitationStatus.Accepted || i.ExpiresAtUtc > nowUtc)?.Status;
        }

        public Task<IReadOnlyList<DietologistInvitation>> GetOpenForUpdateAsync(UserId clientUserId, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<DietologistInvitation>>(_invitations
                .Where(i => i.ClientUserId == clientUserId && i.Status is DietologistInvitationStatus.Pending or DietologistInvitationStatus.Accepted)
                .OrderByDescending(i => i.Status == DietologistInvitationStatus.Accepted)
                .ToList());

        public Task LockClientAsync(UserId clientUserId, CancellationToken cancellationToken) => Task.CompletedTask;
        public Task LockClientsAsync(IReadOnlyCollection<UserId> clientUserIds, CancellationToken cancellationToken) => Task.CompletedTask;

        private readonly List<DietologistInvitation> _invitations = [];
        public List<DietologistInvitation> Added { get; } = [];

        public void Seed(DietologistInvitation invitation) => _invitations.Add(invitation);

        public Task<DietologistInvitationReadModel?> GetByIdReadModelAsync(
            DietologistInvitationId id,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(ToReadModel(_invitations.FirstOrDefault(i => i.Id == id)));

        public Task<DietologistInvitation?> GetByIdAsync(
            DietologistInvitationId id,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_invitations.FirstOrDefault(i => i.Id == id));

        public Task<DietologistInvitationReadModel?> GetByClientAndStatusReadModelAsync(
            UserId clientUserId, DietologistInvitationStatus status, CancellationToken cancellationToken = default) =>
            Task.FromResult(ToReadModel(_invitations.FirstOrDefault(i => i.ClientUserId == clientUserId && i.Status == status)));

        public Task<DietologistInvitation?> GetByClientAndStatusAsync(
            UserId clientUserId, DietologistInvitationStatus status, bool asTracking = false, CancellationToken cancellationToken = default) =>
            Task.FromResult(_invitations.FirstOrDefault(i => i.ClientUserId == clientUserId && i.Status == status));

        public Task<DietologistInvitationReadModel?> GetActiveByClientReadModelAsync(
            UserId clientUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult(ToReadModel(_invitations.FirstOrDefault(
                i => i.ClientUserId == clientUserId && i.Status == DietologistInvitationStatus.Accepted)));

        public Task<DietologistInvitation?> GetActiveByClientAsync(
            UserId clientUserId, bool asTracking = false, CancellationToken cancellationToken = default) =>
            Task.FromResult(_invitations.FirstOrDefault(
                i => i.ClientUserId == clientUserId && i.Status == DietologistInvitationStatus.Accepted));

        public Task<DietologistDashboardInvitationReadModel?> GetActiveDashboardInvitationAsync(
            UserId clientUserId,
            UserId dietologistUserId,
            CancellationToken cancellationToken = default) {
            DietologistInvitation? invitation = _invitations.SingleOrDefault(i =>
                i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId &&
                i.Status == DietologistInvitationStatus.Accepted);
            return Task.FromResult(invitation is null ? null : new DietologistDashboardInvitationReadModel(
                invitation.Id.Value,
                invitation.ShareMeals,
                invitation.ShareStatistics,
                invitation.ShareWeight,
                invitation.ShareWaist,
                invitation.ShareGoals,
                invitation.ShareHydration,
                invitation.ShareFasting));
        }

        public async Task<ClientOverviewReadModel?> GetActiveClientOverviewAsync(
            UserId clientUserId, UserId dietologistUserId, CancellationToken cancellationToken) {
            DietologistInvitationReadModel? invitation = await GetActiveByClientAndDietologistReadModelAsync(
                clientUserId, dietologistUserId, cancellationToken);
            return invitation is null ? null : new ClientOverviewReadModel(
                invitation.InvitationId, invitation.Permissions, TimeZoneId: null, OpenTaskCount: 0, CompletedTaskCount: 0);
        }

        public Task<DietologistInvitationReadModel?> GetActiveByClientAndDietologistReadModelAsync(
            UserId clientUserId, UserId dietologistUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult(ToReadModel(_invitations.FirstOrDefault(
                i => i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId
                     && i.Status == DietologistInvitationStatus.Accepted)));

        public Task<DietologistInvitation?> GetActiveByClientAndDietologistAsync(
            UserId clientUserId, UserId dietologistUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult(_invitations.FirstOrDefault(
                i => i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId
                     && i.Status == DietologistInvitationStatus.Accepted));

        public Task<IReadOnlyDictionary<UserId, RecommendationRecipientReadModel>> GetActiveRecipientsAsync(
            UserId dietologistUserId, IReadOnlyCollection<UserId> clientIds, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<UserId, RecommendationRecipientReadModel>>(
                _invitations.Where(i => i.DietologistUserId == dietologistUserId && clientIds.Contains(i.ClientUserId)
                                        && i.Status == DietologistInvitationStatus.Accepted)
                    .ToDictionary(i => i.ClientUserId, i => new RecommendationRecipientReadModel(i.Id, ToReadModel(i)!.Permissions)));

        public Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistReadModelsAsync(
            UserId dietologistUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<DietologistInvitationReadModel>>(
                _invitations.Where(i => i.DietologistUserId == dietologistUserId
                                        && i.Status == DietologistInvitationStatus.Accepted)
                    .Select(static invitation => ToReadModel(invitation)!)
                    .ToList());

        public Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistPageReadModelsAsync(
            UserId dietologistUserId,
            int page,
            int limit,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<DietologistInvitationReadModel>>(
                _invitations.Where(i => i.DietologistUserId == dietologistUserId
                                        && i.Status == DietologistInvitationStatus.Accepted)
                    .Skip((page - 1) * limit)
                    .Take(limit)
                    .Select(static invitation => ToReadModel(invitation)!)
                    .ToList());

        public Task<IReadOnlyList<DietologistInvitation>> GetActiveByDietologistAsync(
            UserId dietologistUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<DietologistInvitation>>(
                _invitations.Where(i => i.DietologistUserId == dietologistUserId
                                        && i.Status == DietologistInvitationStatus.Accepted).ToList());

        public Task<bool> HasActiveRelationshipAsync(
            UserId clientUserId, UserId dietologistUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult(_invitations.Any(
                i => i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId
                     && i.Status == DietologistInvitationStatus.Accepted));

        public Task<DietologistInvitation> AddAsync(DietologistInvitation invitation, CancellationToken cancellationToken = default) {
            _invitations.Add(invitation);
            Added.Add(invitation);
            return Task.FromResult(invitation);
        }

        public Task UpdateAsync(DietologistInvitation invitation, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public static DietologistInvitationReadModel? ToReadModel(DietologistInvitation? invitation) =>
            invitation is null
                ? null
                : new(
                invitation.Id.Value,
                invitation.ClientUserId.Value,
                invitation.DietologistUserId?.Value,
                invitation.DietologistEmail,
                GetInvitationProfiles(invitation).Client?.Email ?? "client@example.com",
                GetInvitationProfiles(invitation).Client?.FirstName,
                GetInvitationProfiles(invitation).Client?.LastName,
                GetInvitationProfiles(invitation).Client?.ProfileImage,
                GetInvitationProfiles(invitation).Client?.BirthDate,
                GetInvitationProfiles(invitation).Client?.Gender,
                GetInvitationProfiles(invitation).Client?.HeightCm,
                GetInvitationProfiles(invitation).Client?.ActivityLevel,
                GetInvitationProfiles(invitation).Dietologist?.Email,
                GetInvitationProfiles(invitation).Dietologist?.FirstName,
                GetInvitationProfiles(invitation).Dietologist?.LastName,
                invitation.Status,
                new DietologistPermissionsReadModel(
                    invitation.ShareMeals,
                    invitation.ShareStatistics,
                    invitation.ShareWeight,
                    invitation.ShareWaist,
                    invitation.ShareGoals,
                    invitation.ShareHydration,
                    invitation.ShareProfile,
                    invitation.ShareFasting),
                invitation.CreatedOnUtc,
                invitation.ExpiresAtUtc,
                invitation.AcceptedAtUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserRoleMembershipService : IDietologistRoleGrant {
        public List<UserId> EnsureRoleUserIds { get; } = [];

        public Task GrantAsync(UserId userId, CancellationToken cancellationToken) {
            EnsureRoleUserIds.Add(userId);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private static IDietologistUserContextService CreateAccessCheckedFailingDietologistUserContext(UserId userId) {
        IDietologistUserContextService userContextService = Substitute.For<IDietologistUserContextService>();
        userContextService
            .EnsureCanAccessAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(null));
        userContextService
            .GetAccessibleProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserDietologistProfileModel>(AuthenticationErrors.InvalidToken)));
        return userContextService;
    }

    private static UserClientGoalsModel ToClientGoals(User user) =>
        new(user.DailyCalorieTarget, user.ProteinTarget, user.FatTarget, user.CarbTarget, user.FiberTarget,
            user.HydrationGoal ?? user.WaterGoal, user.HydrationGoal, user.DesiredWeightKg, user.DesiredWaistCm, user.StepGoal);

    private static UserDietologistProfileModel ToDietologistProfile(User user) =>
        new(
            user.Id.Value,
            user.Email,
            user.FirstName,
            user.LastName,
            user.Language,
            user.HasRole(RoleNames.Dietologist), user.IsEmailConfirmed);

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryUserRepository : IUserRepository, ICurrentUserAccessService, IDietologistUserContextService, IUserDietologistProfileReadService {
        private readonly List<User> _users = [];
        private readonly List<Role> _roles = [];

        public void Seed(User user) => _users.Add(user);

        public void SeedRoles(IEnumerable<string> roleNames) {
            foreach (string name in roleNames) {
                _roles.Add(Role.Create(name));
            }
        }

        public Task<User?> GetByIdAsync(UserId id, CancellationToken ct = default) =>
            Task.FromResult(_users.FirstOrDefault(u => u.Id == id));

        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            User? user = _users.FirstOrDefault(u => u.Id == userId);
            Error? error = user switch {
                null => AuthenticationErrors.InvalidToken,
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error);
        }

        public Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = _users.FirstOrDefault(u => u.Id == userId);
            Error? error = user switch {
                null => AuthenticationErrors.InvalidToken,
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error is not null ? Result.Failure<User>(error) : Result.Success(user!));
        }

        public async Task<Result<UserDietologistProfileModel>> GetAccessibleProfileAsync(UserId userId, CancellationToken cancellationToken) {
            Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            return userResult.IsFailure
                ? Result.Failure<UserDietologistProfileModel>(userResult.Error)
                : Result.Success(ToDietologistProfile(userResult.Value));
        }

        public async Task<Result<string>> GetAccessibleUserEmailAsync(
            UserId userId,
            CancellationToken cancellationToken) {
            Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            if (userResult.IsFailure) {
                return Result.Failure<string>(userResult.Error);
            }
            Assert.NotNull(userResult.Value.Email);
            return Result.Success(userResult.Value.Email);
        }

        public async Task<string?> GetUserEmailByIdAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user?.Email;
        }

        public async Task<Result<UserClientGoalsModel>> GetGoalsByIdAsync(
            UserId userId,
            CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null
                ? Result.Failure<UserClientGoalsModel>(DietologistErrors.AccessDenied)
                : Result.Success(ToClientGoals(user));
        }

        public async Task<UserDietologistProfileModel?> FindByEmailAsync(string email, CancellationToken cancellationToken) {
            User? user = await GetByEmailAsync(email, cancellationToken).ConfigureAwait(false);
            return user is null ? null : ToDietologistProfile(user);
        }

        public async Task<UserDietologistProfileModel?> FindByIdAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null ? null : ToDietologistProfile(user);
        }

        public Task<User?> GetByEmailAsync(string email, CancellationToken ct = default) =>
            Task.FromResult(_users.FirstOrDefault(u => string.Equals(u.Email, email, StringComparison.OrdinalIgnoreCase)));

        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<Role>>(_roles.Where(r => names.Contains(r.Name, StringComparer.Ordinal)).ToList());

        public Task<User> AddAsync(User user, CancellationToken ct = default) {
            _users.Add(user);
            return Task.FromResult(user);
        }

        public Task UpdateAsync(User user, CancellationToken ct = default) => Task.CompletedTask;

        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(
            string? search, int page, int limit, bool includeDeleted, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)>
            GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class SequenceUserRepository(params User?[] users) : IUserRepository, IDietologistUserContextService, IUserDietologistProfileReadService {
        private readonly Queue<User?> _users = new(users);

        public Task<User?> GetByIdAsync(UserId id, CancellationToken ct = default) =>
            Task.FromResult(_users.Count > 0 ? _users.Dequeue() : null);

        public Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = _users.Count > 0 ? _users.Dequeue() : null;
            Error? error = user switch {
                null => AuthenticationErrors.InvalidToken,
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error is not null ? Result.Failure<User>(error) : Result.Success(user!));
        }

        public async Task<Result<UserDietologistProfileModel>> GetAccessibleProfileAsync(UserId userId, CancellationToken cancellationToken) {
            Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            return userResult.IsFailure
                ? Result.Failure<UserDietologistProfileModel>(userResult.Error)
                : Result.Success(ToDietologistProfile(userResult.Value));
        }

        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            User? user = _users.Count > 0 ? _users.Peek() : null;
            Error? error = user switch {
                null => AuthenticationErrors.InvalidToken,
                { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                { IsActive: false } => AuthenticationErrors.InvalidToken,
                _ => null,
            };
            return Task.FromResult(error);
        }

        public async Task<Result<string>> GetAccessibleUserEmailAsync(
            UserId userId,
            CancellationToken cancellationToken) {
            Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            if (userResult.IsFailure) {
                return Result.Failure<string>(userResult.Error);
            }
            Assert.NotNull(userResult.Value.Email);
            return Result.Success(userResult.Value.Email);
        }

        public async Task<string?> GetUserEmailByIdAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user?.Email;
        }

        public async Task<Result<UserClientGoalsModel>> GetGoalsByIdAsync(
            UserId userId,
            CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null
                ? Result.Failure<UserClientGoalsModel>(DietologistErrors.AccessDenied)
                : Result.Success(ToClientGoals(user));
        }

        public async Task<UserDietologistProfileModel?> FindByEmailAsync(string email, CancellationToken cancellationToken) {
            User? user = await GetByEmailAsync(email, cancellationToken).ConfigureAwait(false);
            return user is null ? null : ToDietologistProfile(user);
        }

        public async Task<UserDietologistProfileModel?> FindByIdAsync(UserId userId, CancellationToken cancellationToken) {
            User? user = await GetByIdAsync(userId, cancellationToken).ConfigureAwait(false);
            return user is null ? null : ToDietologistProfile(user);
        }

        public Task<User?> GetByEmailAsync(string email, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<Role>>([]);

        public Task<User> AddAsync(User user, CancellationToken ct = default) =>
            Task.FromResult(user);

        public Task UpdateAsync(User user, CancellationToken ct = default) =>
            Task.CompletedTask;

        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(
            string? search, int page, int limit, bool includeDeleted, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)>
            GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryRecommendationRepository :
        IRecommendationReadRepository, IRecommendationReadModelRepository, IRecommendationWriteRepository {
        private readonly List<Recommendation> _recommendations = [];
        public List<Recommendation> Added { get; } = [];

        public void Seed(Recommendation recommendation) => _recommendations.Add(recommendation);

        public Task<IReadOnlyList<RecommendationReadModel>> GetByClientReadModelsAsync(
            UserId clientUserId, int limit = 50, int page = 1, RecommendationId? recommendationId = null,
            bool? archived = null, bool unreadOnly = false, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<RecommendationReadModel>>(
                _recommendations.Where(r => r.ClientUserId == clientUserId)
                    .Where(r => !recommendationId.HasValue || r.Id == recommendationId)
                    .Where(r => !archived.HasValue || archived != r.InvitationId.HasValue)
                    .Where(r => !unreadOnly || !r.IsRead)
                    .Skip((page - 1) * limit)
                    .Take(limit)
                    .Select(ToReadModel)
                    .ToList());

        public Task<IReadOnlyList<Recommendation>> GetByClientAsync(
            UserId clientUserId, int limit = 50, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<Recommendation>>(
                _recommendations.Where(r => r.ClientUserId == clientUserId).Take(limit).ToList());

        public Task<DateOnly?> GetMealDateAsync(UserId clientId, Guid mealId, CancellationToken cancellationToken) =>
            Task.FromResult<DateOnly?>(null);

        public Task<RecommendationReadModel?> GetLatestClientReplyAsync(
            UserId dietologistUserId, UserId clientUserId, DietologistInvitationId invitationId,
            CancellationToken cancellationToken) => Task.FromResult<RecommendationReadModel?>(null);

        public Task<IReadOnlyList<RecommendationReadModel>> GetByDietologistAndClientReadModelsAsync(
            UserId dietologistUserId, UserId clientUserId, int limit = 50, int page = 1,
            RecommendationId? recommendationId = null, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<RecommendationReadModel>>(
                _recommendations.Where(r => r.DietologistUserId == dietologistUserId && r.ClientUserId == clientUserId)
                    .Where(r => !recommendationId.HasValue || r.Id == recommendationId)
                    .Skip((page - 1) * limit)
                    .Take(limit)
                    .Select(ToReadModel)
                    .ToList());

        public Task<IReadOnlyList<Recommendation>> GetByDietologistAndClientAsync(
            UserId dietologistUserId, UserId clientUserId, int limit = 50, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<Recommendation>>(
                _recommendations.Where(r => r.DietologistUserId == dietologistUserId && r.ClientUserId == clientUserId)
                    .Take(limit).ToList());

        public Task<Recommendation?> GetByIdAsync(
            RecommendationId id, bool asTracking = false, CancellationToken cancellationToken = default) =>
            Task.FromResult(_recommendations.FirstOrDefault(r => r.Id == id));

        public Task<Recommendation> AddAsync(Recommendation recommendation, CancellationToken cancellationToken = default) {
            _recommendations.Add(recommendation);
            Added.Add(recommendation);
            return Task.FromResult(recommendation);
        }

        public Task UpdateAsync(Recommendation recommendation, CancellationToken cancellationToken = default) => Task.CompletedTask;

        public Task<int> GetUnreadCountAsync(UserId clientUserId, CancellationToken cancellationToken = default) =>
            Task.FromResult(_recommendations.Count(r => r.ClientUserId == clientUserId && !r.IsRead));

        private static RecommendationReadModel ToReadModel(Recommendation recommendation) =>
            new(
                recommendation.Id.Value,
                recommendation.DietologistUserId.Value,
DietologistFirstName: null,
DietologistLastName: null,
                recommendation.Text,
                recommendation.IsRead,
                recommendation.CreatedOnUtc,
                recommendation.ReadAtUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryNotificationRepository : INotificationRepository {
        private readonly List<Notification> _notifications = [];
        public List<Notification> Added { get; } = [];

        public Task<Notification> AddAsync(Notification notification, CancellationToken ct = default) {
            _notifications.Add(notification);
            Added.Add(notification);
            return Task.FromResult(notification);
        }

        public Task<int> GetVisibleUnreadCountAsync(UserId userId, string? excludedType, CancellationToken ct = default) =>
            Task.FromResult(_notifications.Count(n => n.UserId == userId && !n.IsRead && !string.Equals(n.Type, excludedType, StringComparison.Ordinal)));

        public Task<bool> ExistsAsync(UserId userId, string type, string referenceId, CancellationToken ct = default) =>
            Task.FromResult(_notifications.Any(n => n.UserId == userId && string.Equals(n.Type, type, StringComparison.Ordinal) && string.Equals(n.ReferenceId, referenceId, StringComparison.Ordinal)));

        public Task<Notification?> GetByIdAsync(NotificationId id, bool asTracking = false, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task UpdateAsync(Notification notification, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task MarkAllReadAsync(UserId userId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<IReadOnlyList<Notification>> GetByUserAsync(UserId userId, int limit = 50, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<NotificationReadModel>> GetByUserReadModelsAsync(UserId userId, string? excludedType, int limit = 50, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<NotificationReadModel>>([.. _notifications
                .Where(notification => notification.UserId == userId && !string.Equals(notification.Type, excludedType, StringComparison.Ordinal))
                .Take(limit)
                .Select(notification => new NotificationReadModel(
                    notification.Id.Value,
                    notification.Type,
                    notification.ReferenceId,
                    notification.PayloadJson,
                    notification.IsRead,
                    notification.CreatedOnUtc))]);
        public Task<int> DeleteExpiredBatchAsync(
            IReadOnlyCollection<string> transientTypes,
            DateTime transientReadOlderThanUtc,
            DateTime transientUnreadOlderThanUtc,
            DateTime standardReadOlderThanUtc,
            DateTime standardUnreadOlderThanUtc,
            int batchSize,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryNotificationWriter(
        INotificationRepository notificationRepository,
        IWebPushNotificationSender webPushNotificationSender) : INotificationWriter {
        public async Task AddAsync(
            NotificationRequest request,
            bool sendWebPush = false,
            CancellationToken cancellationToken = default) {
            var notification = Notification.Create(request.UserId, request.Type, request.PayloadJson, request.ReferenceId);
            await notificationRepository.AddAsync(notification, cancellationToken).ConfigureAwait(false);

            if (sendWebPush) {
                await webPushNotificationSender.SendAsync(notification, cancellationToken).ConfigureAwait(false);
            }
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubPasswordHasher(bool verifyResult = true) : IPasswordHasher {
        public string Hash(string password) => $"hashed-{password}";
        public bool Verify(string password, string hashedPassword) => verifyResult;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeEmailSender : IDietologistEmailSender {
        public int SentCount { get; private set; }

        public Task SendDietologistInvitationAsync(DietologistInvitationMessage message, CancellationToken cancellationToken = default) {
            SentCount++;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingEmailSender : IDietologistEmailSender {
        public Task SendDietologistInvitationAsync(DietologistInvitationMessage message, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("SMTP unavailable");
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(DateTime.UtcNow);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeNotificationPusher : INotificationPusher {
        public bool PushCalled { get; private set; }

        public Task PushUnreadCountAsync(Guid userId, int count, CancellationToken cancellationToken = default) {
            PushCalled = true;
            return Task.CompletedTask;
        }

        public Task PushNotificationsChangedAsync(Guid userId, CancellationToken cancellationToken = default) {
            PushCalled = true;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ImmediatePostCommitActionQueue : IPostCommitActionQueue {
        public void Discard() { }
        public bool HasActions => false;

        public void Enqueue(string actionName, Func<CancellationToken, Task> action) {
            action(CancellationToken.None).GetAwaiter().GetResult();
        }

        public Task FlushAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeWebPushNotificationSender : IWebPushNotificationSender {
        public bool SendCalled { get; private set; }

        public Task SendAsync(Notification notification, CancellationToken cancellationToken = default) {
            SendCalled = true;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingDashboardSnapshotBuilder : IDashboardSnapshotBuilder {
        public Task<Result<DashboardSnapshotModel>> BuildAsync(
            DashboardSnapshotRequest request,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class FailingDashboardSnapshotBuilder : IDashboardSnapshotBuilder {
        public Task<Result<DashboardSnapshotModel>> BuildAsync(
            DashboardSnapshotRequest request,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(Result.Failure<DashboardSnapshotModel>(DietologistErrors.AccessDenied));
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingDashboardSnapshotBuilder(
        DashboardSnapshotModel snapshot, Action? onBuilt = null) : IDashboardSnapshotBuilder {
        public DashboardSnapshotRequest? LastRequest { get; private set; }

        public Task<Result<DashboardSnapshotModel>> BuildAsync(
            DashboardSnapshotRequest request,
            CancellationToken cancellationToken = default) {
            LastRequest = request;
            onBuilt?.Invoke();
            return Task.FromResult(Result.Success(snapshot));
        }
    }
}
